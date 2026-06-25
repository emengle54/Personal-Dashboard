# File Naming System

Required convention:

```text
YYYY-MM-DD_Department_Workstream_Project_DocumentType_Version_Status.ext
```

Accepted departments:

- `USMedicalAffairs`
- `USPV`
- `GlobalPV`
- `AI`

Accepted status values:

- `Draft`
- `Review`
- `Final`
- `Archived`

Version format is always `V01`, `V02`, `V03`. The system suggests the next version but refuses to overwrite an existing path.

## Living Nomenclature Checks

When files are indexed, created, modified, or detected by the watcher, the File Finder and Organizer Agent checks whether they follow the standard. Files that are missing the date, department, workstream, document type, `V##` version, or status are added to rename/version review.

New standard files can be proposed from Settings. The generated name follows the same convention and file creation still requires confirmation.

Examples:

```text
2026-05-22_USMedicalAffairs_VIZZ_MSLTraining_Deck_V01_Draft.pptx
2026-05-22_USPV_AEIntake_ProcessGuide_V02_Final.docx
2026-05-22_GlobalPV_Expansion_SOP_V01_Draft.docx
2026-05-22_AI_GlobalPV_AgentWorkflow_Spec_V01_Draft.md
2026-05-22_USPV_AI_AEIntakeAutomation_Workflow_V01_Review.docx
```
