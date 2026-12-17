# Usage: perl ci/limit.pl <seconds> <command...>
# Runs the command in its own process group and kills the group when the time is up (macOS has no
# `timeout`). Exits 124 on a timeout, else with the exit code of the command.
use strict;
use warnings;
use POSIX qw(setpgid);

my $limit = shift @ARGV;
die "usage: limit.pl <seconds> <command...>\n" unless defined $limit && @ARGV;

my $pid = fork();
die "fork: $!\n" unless defined $pid;
if ($pid == 0) {
  setpgid(0, 0);
  exec { $ARGV[0] } @ARGV or die "exec $ARGV[0]: $!\n";
}

my $timed_out = 0;
$SIG{ALRM} = sub {
  $timed_out = 1;
  print STDERR "limit.pl: $limit s are up, stopping the command\n";
  kill 'TERM', -$pid;
  sleep 5;
  kill 'KILL', -$pid;
};
alarm $limit;
my $done;
do { $done = waitpid($pid, 0) } while ($done == -1 && $!{EINTR});
alarm 0;
exit 124 if $timed_out;
exit(($? & 127) ? 128 + ($? & 127) : $? >> 8);
