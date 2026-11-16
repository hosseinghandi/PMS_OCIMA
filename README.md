# PMS OCIMA

The desktop app stores its main data in the current user's Electron user-data
folder, under `data/delta`, `data/qgrind`, and `data/general`. The main
location cannot be changed. File > Configura cartella backup continues to
configure a separate automatic backup location.

On Windows, close the app normally before uninstalling. The uninstaller asks
for a folder and saves a new copy of `data` there before asking for final
confirmation. Cancelling or failing to copy stops the uninstall. The
configured backup is not deleted. Silent uninstall is not supported, except
for installer updates, which do not remove user data.

Older custom data locations are no longer read or removed automatically.
If needed, copy the files from the old location into the appropriate
`data/delta` or `data/qgrind` folder while the app is closed, taking care not
to overwrite data you wish to keep.

For Qgrind, `Execution` values WAIT and WAITING are shown as WAIT while the
machine is running. A wait of up to five seconds remains part of the current
run; a longer wait is counted as a stop from the first observed wait. Cycle
cycle start is inferred from the effective run state.
The job activity list and PDF report show the start and end of recorded waits.
Waits recorded before this feature cannot be recovered from earlier samples.
Qgrind does not provide explicit cycle start and finish signals: the app infers
cycle start from RUN and cycle finish from `Execution = STOPPED`. A wait
longer than five seconds counts as STOP from its beginning but does not close
the cycle; subsequent RUN periods remain in that cycle. Short waits count as
RUN time. The activity list groups cycle events, including waits, and cycles
over six hours are marked suspicious. Historical WAIT rows previously marked
as cycle finishes are interpreted as waits, not finishes.

Delta cycles are reconstructed from the existing recordings: the first RUN or
Inizio Ciclo opens a cycle, repeated starts, stops and alarms stay inside it,
and the first Fine Ciclo closes it. Cycle duration is observed RUN time only.
Cycles without a finish remain incomplete and are marked for review when the
job changes or recording is no longer live. A cycle whose first Inizio Ciclo
is not followed by Fine Ciclo within six hours is also marked for review,
including while it is still open; a late finish does not remove that warning.
The six-hour check uses elapsed time, not RUN time. Existing manual production choices
remain associated with their original cycle start time; review them after
historical cycles are merged.

When a machine runs without an assigned job, each completed cycle is recorded
under its own numbered `Senza Lavorazione` entry. Rename an entry from the jobs
screen to assign it; renaming to an existing job merges their recorded data.
Once a job reaches its requested production quantity, new activity goes to the
next queued job or, if none remains, to an unassigned entry in that machine's
data folder. Unassigned entries do not take a place in the work queue. The existing 20 MB
per-machine limit still applies, and the oldest samples are removed at the limit.
