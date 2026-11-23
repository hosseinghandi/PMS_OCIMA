# PMS OCIMA

## Mikron / StateMonitor

Mikron has the same Controllo, Lavorazioni and Analisi navigation as the other
machines. Its data comes from StateMonitor, not the platform's local job queue.
Lavorazione is the StateMonitor job number; a job is identified by its number,
workstep and batch. The latest reported quantities are shown, not quantities
inferred from cycles. A database insert does not mean StateMonitor has
accepted the job: check the import status and message in Lavorazioni.
The job detail shows a scrollable history of reported status transitions and
their quantities, with StateMonitor colours for the observed job states.
StateMonitor can report quantity changes separately from status changes; a
quantity-only record does not replace the current job status.

Enable the StateMonitor external reporting database and job data import.
The app automatically selects the unique active `TNC620` machine and uses
external machine-ID mapping. The corresponding `EXTERNAL_ID` must be
configured in `JOB_IMPORT_MACHINE_MAPPING_V2`. The PostgreSQL user
needs SELECT on the reporting tables and INSERT on `public.job_import_v2`.
The connection defaults to
`localhost:28010`, database `statemonitor`, user `statemonitor`, schema
`public`. Set `STATEMONITOR_PASSWORD` (or `postgresPassword`) in the process
environment or the working directory's `.env`. For an installed app started
elsewhere, set `STATEMONITOR_ENV_FILE` to the file's absolute path. Optional
settings are `STATEMONITOR_HOST`, `STATEMONITOR_PORT`, `STATEMONITOR_DATABASE`,
`STATEMONITOR_USER`, and `STATEMONITOR_MACHINE_NAME`. Restart the backend after changes. `.env` files are
ignored by Git; never commit credentials. The StateMonitor API is local-only;
do not expose the development proxy to untrusted networks.

The form sends real jobs. Lavorazione, workstep, batch number and production
quantity are required. Batch quantity and part name are optional. If batch
quantity is omitted, the app sends the batch number as the batch quantity;
in that case the batch number must be between 1 and 2,147,483,647. The
advanced options allow an optional priority, planned start, latest end and
description. Dates are stored as local wall-clock times in StateMonitor's
timestamp-without-time-zone columns; leave fields empty to omit them.
StateMonitor normally polls every 30 seconds; the workspace refreshes every 10 seconds.
Retry an uncertain submission with unchanged fields; the external ID is retained
in the browser until a successful response or an explicit reset. Check the
previous result before starting a new submission. Form values are not retained
across restarts.

The latest reported machine state does not prove that the machine is online.
Both job submission forms are blocked unless the latest reported state is
`IDLE`; the backend checks it again before inserting a new job. This is based
on StateMonitor reporting and is not a real-time machine safety interlock.
The control page distinguishes database connectivity from the last reported
machine connection and displays machine messages without classifying them as
active alarms.
Productive time is attributed only when exactly one active job can be verified
from the job history; otherwise it is left unassigned or marked unverifiable.
Unknown machine states are not treated as stopped or alarms. Graphs and times
end at the last available event, rather than assuming the last state is still
current. The workspace reads at most 5,000 recent rows per reporting table and
warns when this limit is reached; job attribution is disabled if job history
is truncated. Reporting may be delayed or incomplete depending on StateMonitor
and machine configuration. PDF quantities are the latest reported totals, not
production within the selected period.

Editing, deleting, resetting, reordering and manually changing cycle production
are not performed locally for Mikron; manage these actions in StateMonitor.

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
