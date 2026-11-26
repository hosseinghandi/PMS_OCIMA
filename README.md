# PMS OCIMA

## Mikron / StateMonitor

Mikron has the same Controllo and Lavorazioni navigation as the other machines;
its analysis is available from Overall. Its data comes from StateMonitor, not
the platform's local job queue.
Lavorazione is the StateMonitor job number; a job is identified by its number,
workstep and batch. The latest reported quantities are shown, not quantities
inferred from cycles. A database insert does not mean StateMonitor has
accepted the job: check the import status and message in Lavorazioni.
The job detail shows a scrollable history of reported status transitions and
their quantities, with StateMonitor colours for the observed job states. Its
job-state pie chart can be expanded below this list.
StateMonitor can report quantity changes separately from status changes; a
quantity-only record does not replace the current job status.
Job durations sum completed `STARTED`, `MOUNT` and `IN_PROGRESS` intervals
up to the next reported state of the same job. RUN is `IN_PROGRESS`, not the
sum of all job states; total duration is the sum of those three states.
Stopped and open intervals are excluded, and all values are limited to
available history. Missing completed intervals are shown as `—` and omitted
from the job detail pie; they are not estimated.

Enable the StateMonitor external reporting database and job data import.
The app automatically selects the unique active `TNC620` machine and uses
external machine-ID mapping. The corresponding `EXTERNAL_ID` must be
configured in `JOB_IMPORT_MACHINE_MAPPING_V2`. The PostgreSQL user
needs SELECT on the reporting tables and INSERT on `public.job_import_v2`.
The connection defaults to
`localhost:28010`, database `statemonitor`, user `statemonitor`, schema
`public`. All connection settings (`host`, `port`, `database`, `user`, `password`,
`machineName`) are read from `data/mikron/statemonitor-config.json` inside the app's
data folder (installed app: `%APPDATA%\PMS_OCIMA\data\mikron\`). Environment variables
and `.env` are not used. Restart the backend after changes. The data folder is ignored
by Git; never commit credentials. The StateMonitor API is local-only;
do not expose the development proxy to untrusted networks.

Delta and Qgrind samples, job metadata, settings, and production overrides are stored
under `%APPDATA%\PMS_OCIMA\data\delta\` and `%APPDATA%\PMS_OCIMA\data\qgrind\` on
Windows. The installed app and the standalone backend use this local app-data folder
by default; `DELTA_DATA_DIR` is an explicit override. The repository `data` folder is
not the default storage location.
The preparation threshold is saved per Lavorazione in `jobs.json` and can be
enabled or disabled without losing its value. Cycles shorter than the enabled
threshold are preparation even if previously marked as production. Applying
the enabled condition clears manual choices for matching finished cycles; manual
choices for other cycles remain in `cycle-production.json`. A yellow warning
does not determine the classification.
Delta and Qgrind analysis, Overall, and reports split recorded RUN into production
and preparation using the full cycle before restricting it to the selected period.
Alarm and stopped intervals are separate. A live cycle remains RUN production
until it ends and the condition can be evaluated, unless manually marked as
preparation. Applying the condition does not clear choices for an unfinished
live cycle because its final duration is not yet known; if the condition is
disabled later, that saved choice applies again unless the condition was
reapplied after the cycle ended. The condition also
excludes time in alarm from cycle RUN. These
calculations do not change the stored machine samples.
In a Delta or Qgrind Lavorazione, "Unisci cicli in un pezzo" lets an operator
select at least two finished production cycles and count them as one piece.
Their RUN times are summed for the group; the original cycles and machine
samples remain intact. Groups can be separated again in the same dialog.
Groups can also be edited in place. Changes remain a draft until the operator
selects Apply, reviews the summary and confirms with the existing admin password.
If a grouped cycle is later classified as preparation, it no longer contributes
to the group's production count or RUN time; changing it back restores it.
Groups are saved per job in the local `jobs.json` and may change the job's
finished status and automatic queue. The selector shows the latest 1000 cycles.

The form sends real jobs. Commessa, Lavorazione, workstep, batch number and production
quantity are required. Commessa is stored in StateMonitor's `item_name` field;
older entries may instead contain a part name or be empty. Batch quantity is optional. If batch
quantity is omitted, the app sends the batch number as the batch quantity;
in that case the batch number must be between 1 and 2,147,483,647. The
advanced options allow an optional priority, planned start, latest end and
description. Dates are stored as local wall-clock times in StateMonitor's
timestamp-without-time-zone columns; leave fields empty to omit them.
StateMonitor normally polls every 30 seconds; the workspace refreshes every 10 seconds.
The import identifies the destination machine through its mapping, but does
not confirm that the job has been assigned or started; check the reported job
state in StateMonitor. An absent state is shown as "Stato non segnalato".
Retry an uncertain submission with unchanged fields; the external ID is retained
in the browser until a successful response or an explicit reset. Check the
previous result before starting a new submission. Form values are not retained
across restarts. An exact retry of a previously inserted job with a blank
`item_name` remains possible; new jobs cannot omit Commessa.
For older jobs without an `item_name`, app-only corrections can be stored in
`data/general/statemonitor-commissions.json` as a JSON array of objects with
string fields `number`, `workstep`, `batch` and `commission`. They are matched
by all three job identity fields and do not modify StateMonitor. A reported
`item_name` takes precedence; duplicate or invalid entries are reported as
errors. The file is included in the automatic backup.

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
current. The analysis pie charts and grouped Lavorazioni list share the
selected period; the PDF uses the same period. Blank bounds select all available
data, and the selected end minute is included. Quick periods end at the latest
available recording; if the full history fits in the period, the chart remains
unchanged. Delta and Qgrind show RUN, non-use
and error; their grouping uses the latest stored commessa for each Lavorazione.
Their period PDF includes jobs from uncapped totals and warns if its detailed
state history was limited to the last 4,000 transitions.
Mikron analysis shows productive and IDLE (non-use) machine states, plus
verified job `STARTED` and `MOUNT` intervals as start and preparation.
Start and preparation take precedence over overlapping machine states, so
time is not counted twice; their analysis totals can differ from the completed
job-state durations in job details. Unknown machine states are excluded unless
a uniquely verified job is in `STARTED` or `MOUNT`. All time without a verified
job is excluded from Mikron analysis, including productive and IDLE time.
IDLE is not necessarily power-off; error durations are not available for
Mikron. The workspace reads at most 5,000 recent rows per reporting table and
warns when this limit is reached; job attribution is disabled if job history
is truncated. Reporting may be delayed or incomplete depending on StateMonitor
and machine configuration. PDF quantities are the latest reported totals, not
production within the selected period.

The Overall sidebar view provides a card for each machine, opening its analysis
with period controls and PDF. On Overall, the combined Lavorazioni list below
the cards groups results by machine and then commessa. Machine, commessa and job
filters can be combined; unavailable machine data is reported separately.
The combined list uses all available history, not the period selected in a
machine's analysis.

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

For Delta, the app's local queue is the source of the Lavorazione being
recorded. It synchronizes its current name, commessa and requested quantity
to the display-only OPC UA tags `Commessa`, `NumeroOrdine` and `QtaRichiesta`
(all strings). Synchronization also runs during RUN, while manual submission
remains blocked during RUN. An unassigned entry is displayed when one is
being recorded; otherwise the tags are cleared if the queue is empty.
Synchronization errors are shown in the app and retried. PLC writes are
separate operations, so the operator display can temporarily disagree with
the app after a communication or write failure.

When a machine runs without an assigned job, each completed cycle is recorded
under its own numbered `Senza Lavorazione` entry. Rename an entry from the jobs
screen to assign it; renaming to an existing job merges their recorded data.
Once a job reaches its requested production quantity, new activity goes to the
next queued job or, if none remains, to an unassigned entry in that machine's
data folder. Unassigned entries do not take a place in the work queue. The existing 20 MB
per-machine limit still applies, and the oldest samples are removed at the limit.
