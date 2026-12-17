// Guesses when the next video frame is shown, from the times of the last frames.
/** `nextMs` when there is no guess. */
export const NO_NEXT_MS = -1;
const WINDOW = 48;
const MIN_FRAMES = 24;
// frames that are enough after a seek, when their period is the one seen before it, and at the
// start, when it is a standard one
const MIN_FRAMES_AFTER_SEEK = 4;
// spacings that do not fit the period (a dropped frame) that are forgiven in a row
const MAX_ODD_SPACINGS = 2;
const WHOLE_MS_EPSILON = 1e-6;
// a period of rounded times differs from the average by 1 ms at most
const WHOLE_MS_PERIOD_TOLERANCE = 1.01;
const EXACT_PERIOD_TOLERANCE = 0.5;
const ROUNDING_HALF = 0.5;
const EDGE_EPSILON = 1e-6;
const TIE_MARGIN = 1e-3;
// the window's average period is this close to the frame rate it belongs to
const PERIOD_MATCH_MS = 0.5;
const STANDARD_PERIODS_MS = [
    1000 / 120,
    1001 / 60,
    1000 / 60,
    1000 / 50,
    1001 / 30,
    1000 / 30,
    1000 / 25,
    1001 / 24,
    1000 / 24,
];
export class NextFramePredictor {
    /** The average time between the frames in the window, in ms. 0 until there are enough. */
    periodMs = 0;
    times = new Float64Array(WINDOW);
    count = 0;
    newest = 0;
    lastGuess = NO_NEXT_MS;
    // the period before a seek, 0 for none
    seekPeriodMs = 0;
    oddSpacings = 0;
    // set until a rate change was seen: a few frames that fit a standard rate are then enough
    quickStart = true;
    /**
     * Forgets the frames and the period, after a change of rate.
     * @frameLoop
     */
    reset() {
        this.forgetRate();
        this.quickStart = true;
    }
    /** @frameLoop */
    forgetRate() {
        this.count = 0;
        this.periodMs = 0;
        this.seekPeriodMs = 0;
        this.oddSpacings = 0;
        this.lastGuess = NO_NEXT_MS;
    }
    /**
     * Forgets the frames, after a seek or a pause, and keeps the period to check the next frames
     * against, so a few of them are enough to guess again.
     * @frameLoop
     */
    seek() {
        if (this.periodMs > 0)
            this.seekPeriodMs = this.periodMs;
        this.count = 0;
        this.periodMs = 0;
        this.lastGuess = NO_NEXT_MS;
    }
    /**
     * Adds the time of a presented frame, in ms. Returns the time the next frame is expected at, in
     * ms, or NO_NEXT_MS while the rate is not steady or the rounding leaves two possible times.
     * @frameLoop
     */
    next(ms) {
        // a muxer that does not round to the nearest ms would make the fit wrong again and again
        if (this.lastGuess !== NO_NEXT_MS && wholeMs(ms) !== wholeMs(this.lastGuess)) {
            this.oddSpacing(this.periodMs);
        }
        this.lastGuess = this.guess(ms);
        return this.lastGuess;
    }
    /** @frameLoop */
    guess(ms) {
        if (this.count >= MIN_FRAMES) {
            const tolerance = this.allWhole() && isWholeMs(ms) ? WHOLE_MS_PERIOD_TOLERANCE : EXACT_PERIOD_TOLERANCE;
            if (Math.abs(ms - this.at(0) - this.periodMs) > tolerance) {
                this.oddSpacing(this.periodMs);
            }
        }
        else if (this.seekPeriodMs > 0 && this.count > 0) {
            const tolerance = this.allWhole() && isWholeMs(ms) ? WHOLE_MS_PERIOD_TOLERANCE : EXACT_PERIOD_TOLERANCE;
            if (Math.abs(ms - this.at(0) - this.seekPeriodMs) > tolerance) {
                this.oddSpacing(this.seekPeriodMs);
            }
        }
        this.newest = (this.newest + 1) % WINDOW;
        this.times[this.newest] = ms;
        if (this.count < WINDOW)
            this.count++;
        if (this.quickStart &&
            this.periodMs === 0 &&
            this.seekPeriodMs === 0 &&
            this.count >= MIN_FRAMES_AFTER_SEEK) {
            // The newest frames at a standard rate are kept and checked like the frames after a seek,
            // and the older ones, which do not fit it, are dropped.
            const period = this.standardPeriod();
            if (period > 0) {
                this.count = MIN_FRAMES_AFTER_SEEK;
                this.seekPeriodMs = period;
            }
        }
        const needed = this.seekPeriodMs > 0 ? MIN_FRAMES_AFTER_SEEK : MIN_FRAMES;
        if (this.count < needed)
            return NO_NEXT_MS;
        this.periodMs = (ms - this.at(this.count - 1)) / (this.count - 1);
        if (this.count >= MIN_FRAMES) {
            this.seekPeriodMs = 0;
            this.oddSpacings = 0;
        }
        else if (Math.abs(this.periodMs - this.seekPeriodMs) > PERIOD_MATCH_MS) {
            this.forgetRate();
            this.quickStart = false;
            return NO_NEXT_MS;
        }
        if (!this.allWhole())
            return ms + this.periodMs;
        return this.nextWholeMs();
    }
    // A frame that does not fit is a dropped frame or a pause more often than a new rate: the frames
    // start over and the period stays. A third one in a row is a new rate.
    /** @frameLoop */
    oddSpacing(periodMs) {
        if (this.oddSpacings >= MAX_ODD_SPACINGS) {
            this.forgetRate();
            this.quickStart = false;
            return;
        }
        this.oddSpacings++;
        this.seekPeriodMs = periodMs;
        this.count = 0;
        this.periodMs = 0;
        this.lastGuess = NO_NEXT_MS;
    }
    // The standard period the newest MIN_FRAMES_AFTER_SEEK frames are spaced by, 0 for none.
    /** @frameLoop */
    standardPeriod() {
        const last = MIN_FRAMES_AFTER_SEEK - 1;
        let whole = true;
        for (let age = 0; age <= last; age++)
            if (!isWholeMs(this.at(age)))
                whole = false;
        const tolerance = whole ? WHOLE_MS_PERIOD_TOLERANCE : EXACT_PERIOD_TOLERANCE;
        const averageMs = (this.at(0) - this.at(last)) / last;
        for (let i = 0; i < STANDARD_PERIODS_MS.length; i++) {
            const period = STANDARD_PERIODS_MS[i];
            if (Math.abs(period - averageMs) > PERIOD_MATCH_MS)
                continue;
            let fits = true;
            for (let age = 0; age < last && fits; age++) {
                fits = Math.abs(this.at(age) - this.at(age + 1) - period) <= tolerance;
            }
            if (fits)
                return period;
        }
        return 0;
    }
    /** @frameLoop */
    at(age) {
        return this.times[(this.newest - age + WINDOW) % WINDOW];
    }
    /** @frameLoop */
    allWhole() {
        for (let age = 0; age < this.count; age++)
            if (!isWholeMs(this.at(age)))
                return false;
        return true;
    }
    // Container timestamps are rounded to whole ms, so the times alone do not give the next one.
    /** @frameLoop */
    nextWholeMs() {
        let earliest = Number.POSITIVE_INFINITY;
        let latest = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < STANDARD_PERIODS_MS.length; i++) {
            const period = STANDARD_PERIODS_MS[i];
            if (Math.abs(period - this.periodMs) > PERIOD_MATCH_MS)
                continue;
            let low = Number.NEGATIVE_INFINITY;
            let high = Number.POSITIVE_INFINITY;
            for (let age = 0; age < this.count; age++) {
                const center = this.at(age) + age * period;
                low = Math.max(low, center - ROUNDING_HALF);
                high = Math.min(high, center + ROUNDING_HALF);
            }
            if (low > high + EDGE_EPSILON)
                continue;
            // every frame is a whole ms off the same fraction: the times are exact, not rounded
            if (high - low > 1 - EDGE_EPSILON) {
                low = this.at(0);
                high = low;
            }
            earliest = Math.min(earliest, low + period);
            latest = Math.max(latest, high + period);
        }
        // a time on the edge of two whole ms may be rounded either way by the muxer
        const first = Math.round(earliest - TIE_MARGIN);
        return first === Math.round(latest + TIE_MARGIN) ? first : NO_NEXT_MS;
    }
}
/** @frameLoop */
function wholeMs(ms) {
    return Math.floor(ms + WHOLE_MS_EPSILON);
}
/** @frameLoop */
function isWholeMs(ms) {
    return Math.abs(ms - Math.round(ms)) < WHOLE_MS_EPSILON;
}
