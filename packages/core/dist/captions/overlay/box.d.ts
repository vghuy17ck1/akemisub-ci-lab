export interface Box {
    top: number;
    left: number;
    right: number;
    bottom: number;
}
export interface Size {
    readonly width: number;
    readonly height: number;
}
export type Axis = '-x' | '+x' | '-y' | '+y';
export declare function makeBox(left: number, top: number, width: number, height: number): Box;
export declare function moveBox(box: Box, axis: Axis, delta: number): void;
export declare function boxesCollide(a: Box, b: Box): boolean;
export declare function isWithin(container: Size, box: Box): boolean;
/**
 * Moves `box` one px at a time along each axis in turn until it is inside the container and clear
 * of `boxes`. Returns the first position that fits, else the one with the largest share of its
 * area inside, else the starting position.
 */
export declare function avoidBoxCollisions(container: Size, box: Box, boxes: readonly Box[], axes: readonly Axis[]): Box;
