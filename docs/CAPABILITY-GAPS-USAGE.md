# Search, edit documents, and handle terminal questions

These operations use the existing Personal Commands runtime and owner settings. Check the selected device with devices.capabilities and documents.status. A missing cached ChatGPT binding does not mean the computer is disconnected; devices.call can use the device's actual advertised schema.

## Search files

Use filesystem.search for a short search, or filesystem.search_start followed by search_read for a stream of results. Retain searchId and pass offset=nextOffset; reads do not consume the rows. Cancel the same searchId with search_cancel. Do not start it again just to recover output.

```json
{"path":"/owned/project","pattern":"Invoice \\d+","regex":true,"contextLines":2,"extensions":["txt"],"maxResults":100}
```

The regex dialect is ECMAScript Unicode per physical line. Rows contain source byte hashes, line numbers, bounded text and context. Inspect status, skipped, truncation and scope. This is per-file observation, not an atomic snapshot of a changing tree. Search caches expire within ten minutes or 32 retained sessions and do not survive restart.

## Edit an existing spreadsheet

Read the source first and use its actual sheet/range names. Generate a new verified editable copy with a stable operationKey and follow documents.verify. Originals are preserved. For explicit replacement, use the existing authorized filesystem publication operation after checking the intended destination.

```json
{
  "version":1,
  "kind":"workbook_edit",
  "template":"/owned/source.xlsx",
  "ranges":[{
    "sheet":"Data",
    "range":"A2:C2",
    "cells":[[{"value":7},{"value":13},{"formula":"=A2*B2"}]]
  }]
}
```

Cells are typed: strings beginning with `=` remain strings under value; formulas require formula. Null clears a value. Normal calculation metadata is preserved, and actual formula caches are checked against the frozen calculation backend. A wrapped static PDF view accompanies the editable workbook. Existing pivots use the existing refresh profile; macro/external, array/shared formula structures and arbitrary object editing are not qualified here.

## Change Word structure

documents.read returns body part/index and tableIndex. Header/footer selectors refer only to actual source ZIP parts. Supply exact expectedText and select every target against the same original document, before insertion or deletion changes positions.

```json
{
  "version":1,
  "kind":"word_patch",
  "template":"/owned/source.docx",
  "operations":[{
    "action":"insert_after",
    "part":"word/document.xml",
    "index":0,
    "expectedText":"Project plan",
    "text":"Prepared for review"
  }]
}
```

Actions include replace_paragraph, insert_before, insert_after, delete_paragraph and set_table_cell. Unrelated package parts are preserved. Protected fields/revisions, section breaks and merged/complex cells fail explicitly instead of being flattened or silently removed.

## Compose PDF pages

```json
{
  "version":1,
  "kind":"pdf_pages",
  "template":"/owned/first.pdf",
  "additionalTemplates":["/owned/second.pdf"],
  "pages":[
    {"source":1,"page":0,"clockwise":90},
    {"source":0,"page":2,"clockwise":0,"crop":[36,36,576,756]}
  ]
}
```

Source/page indices are zero-based. Omitted pages are excluded; repeated pages are duplicated. Crop coordinates use the source PDF's unrotated coordinate system and must fit its media box. Crop does not remove underlying content and is not redaction. Appearance is checked against independent source rendering. Forms/signatures/encryption and arbitrary text editing require other qualified profiles.

## Handle a terminal question

Use terminal.exec for a one-shot noninteractive command. Use terminal.start, terminal.input and terminal.read when the command can ask questions. Keep the same sessionId, inspect the actual question, then provide the authorized answer. Do not rerun a possibly completed command after an uncertain reply.

activity.partialOutput exposes text without a final newline. waitingForInput=possible is a conservative prompt candidate, not proof of an OS wait. Silence is unknown. A later input clears the old candidate; actual exit status and final target state establish completion. Long output remains pageable with stream/byteOffset from the original session.

Windows managed shells mirror Read-Host prompt text while preserving the native input cmdlet. Other console UI and full-screen terminal applications need a separately qualified PTY backend. No automatic authentication or permission changes are added.
