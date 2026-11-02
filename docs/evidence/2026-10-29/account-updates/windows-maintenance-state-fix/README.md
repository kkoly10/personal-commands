# Windows maintenance state source evidence

`qualification.json` separates updater working-tree source after `d6f79c7` from
stable-only candidate `1e73dad2bcf4611f4ab1659b68e2923d9b397adf`. The candidate is
development/unsigned and unpublished. The current qualification now links the
separate verified installed readback. Source/fixture/build records retain their
original scopes and do not become installed tests.

- `source-hashes.json` and `source/*.txt` retain exact reviewed updater working
  bytes. All four files match the corresponding stable candidate working bytes.
- `native-original-red.tap` retains the original two failing source scenarios:
  parent enrollment selected by Control, and fresh setup offered with an existing
  fixed root. The test was later extended with lookup-error scenarios; the raw red
  is not relabeled with the final test hash or final eight-scenario coverage.
- `native-pre-review-green.tap` and `pre-review-updater-focus.*` are earlier
  records. They predate the independent review's lookup-error correction.
- `native-reviewed-green.tap` is the final two-test updater source regression.
  It executes actual Control scriptblocks and the helper with owned fixtures,
  without constructing Forms or requesting UAC.
- `stable-1e73-focused.*` records 60 passes, zero failures/skips at the separate
  stable source. `stable-1e73-static-check.log` records 509 modules, and
  `stable-1e73-native-preflight.json` records the four actual helper launches.
- `stable-1e73-candidate-verification.json` and the installer build JSON retain
  source, artifact and embedded-tree identity, unchanged protected helper sources
  and unchanged native binaries. They do not prove installation.
- `independent-review.json` records the finding, correction and re-review.
  `original-output-qualification.json` retains the initial local output report
  unchanged, including its original output-relative references.
- `qualification.source-only.json` preserves the exact earlier pending record.
  `files.initial.sha256.json` preserves the initial nineteen-file inventory; its
  original `qualification.json` entry corresponds to that retained source-only
  revision. `files.sha256.json` inventories the current evidence after the
  installed-status update, including both archived revisions.

The separate installed proof is
`../windows11-parity-installed/installed-readback.json`. Final credential
metadata preservation and the nine-check installed synthetic password canary
are now VERIFIED there, with owned cleanup and the earlier discovery failure
retained. Previous unsuccessful setup/UAC attempts are not erased. No new Mac full suite, Windows 10 qualification, global
updater full-suite pass, publisher signature, public release or fleet rollout is
established here.
