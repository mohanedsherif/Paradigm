# Folder Taxonomy

The taxonomy lives in `config/storage-taxonomy.yaml`. Numeric prefixes are intentional because OneDrive sorts by name.

Event structure:

```text
Paradigm Image Library/{YEAR}/{CLIENT_CODE}__{CLIENT_NAME}/{YYYY-MM-DD}__{EVENT_CODE}__{EVENT_NAME}
```

Photographers may upload only under `01_Photographer_Submissions/{SUBMISSION_CODE}__{PHOTOGRAPHER_NAME}` and its configured category folders.

They may not upload into `02_Studio_Working`, `03_Approved`, `04_Final_Deliverables`, or `99_Archive`.
