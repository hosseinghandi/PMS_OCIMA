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
start and end are inferred from the effective run state.
The job activity list and PDF report show the start and end of recorded waits.
Waits recorded before this feature cannot be recovered from earlier samples.
