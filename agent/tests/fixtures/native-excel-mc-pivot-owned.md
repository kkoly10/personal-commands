# Owned native Excel fixture

`native-excel-mc-pivot-owned.xlsx` was generated on the owned Windows computer
using Excel 16.0 during private installation acceptance, October 21, 2026.
It contains six synthetic region/quantity/rate rows and one native pivot table.
No production or customer data is included.

SHA-256: `6711adb08b1231c20ff3b74885b48795ce0f62fa66b9487795ae4bbcc434d04c`.

The original is retained in the installation evidence and was not edited.
Regression tests use copies. Its compatibility declarations exist partly only
inside QName-valued XML attributes; dropping apparently unused prefixes makes
native Excel reject the edited package. Static PDF copies must also remove
stripped pivot references/calculation chains and maintain element order.

This is independent of the preserved R&D fixture/worktree. It does not qualify
arbitrary Excel features, macros, external links, or all original requests.
