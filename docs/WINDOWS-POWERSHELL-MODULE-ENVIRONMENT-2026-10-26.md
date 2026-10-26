# Windows PowerShell child module environment — SCOPE-059

The combined Windows run at `3d5234a` reported five failures after the earlier `b69d5aa` run had passed. These were an environment integration defect: Node inherited PowerShell 7's module search paths, then passed them unchanged to Windows PowerShell 5. The native installer could not resolve `Get-FileHash`, before even checking the privacy hold. The maintenance fixture could not autoload `Get-Acl`. The affected native scripts and their arguments were unchanged between those candidates.

Read-only Node-to-Windows-PowerShell diagnostics found the bundled PowerShell 7 Utility/Security modules before the native Windows modules. Utility lookup produced `CommandNotFoundException`; Security import reported duplicate `ObjectSecurity` type-data members. No matching current Code Integrity denial was observed. This diagnosis does not explain or erase the separately recorded earlier native image signing rejections.

Microsoft documents this exact intermediate-process behavior and recommends omitting `PSModulePath` from the Windows PowerShell child's environment so that it constructs compatible defaults at startup: [about_PSModulePath](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_psmodulepath#starting-windows-powershell-from-powershell-7).

## Design and adversarial review

The correction recognizes only absolute Windows PowerShell system paths under the inherited Windows root: System32, SysWOW64 and Sysnative. It copies the child environment, omits every casing of the inherited module-path key, and leaves the parent environment, other variables, executable, arguments, policy and process ownership unchanged. PowerShell 7, bare executable names, lookalike paths and other operating systems retain their environments.

Path filtering or prepending native folders was rejected: portable PowerShell homes can occur anywhere, and module resolution considers versions. Managed execution instead cleans inherited values before merging a deliberately requested per-command `env.PSModulePath`. Such an explicit override remains supported and can intentionally reintroduce incompatibility. Process-only inherited custom module paths are omitted for the selected Windows PowerShell child; user/machine configuration and explicit module imports remain available. Arbitrary owner Node programs that themselves start PowerShell are outside this first-party launch adapter.

The independent serial review found no blocking defect. Negative cases cover duplicate key casing, custom Windows roots, wrong editions and executable identities, unchanged frozen caller dictionaries, retained ordinary Node environments and explicit compatible custom modules.

## Launch inventory

- `ProcessManager` uses the corrected managed environment before launching its existing ProcessHost. The existing native host inherits that environment; no C# change is needed. This covers shell, terminal, installer handoff and extended Windows providers.
- Direct Node launches bind the same helper: command analysis; maintenance token inspection, existing-executor wake and read-only execution; the Windows script helper; and native Office rendering.
- Python's OCR adapter copies its environment only for its fixed Windows PowerShell subprocess and omits the module-path key there. Mac OCR retains its existing environment.
- Native build entry points are PowerShell scripts. Node native preflight launches existing EXEs and Node, not Windows PowerShell. Neither their launch contracts nor native bytes change in this scope.
- The test preloader also isolates the disposable test worker's inherited module environment because fixture code directly launches Windows PowerShell. Dedicated regressions explicitly inject foreign modules again, so test isolation cannot stand in for production coverage.

## Verification and limits

The original regressions failed 0/3 before the repair, including actual managed native `Get-FileHash` autoload failure. After the repair, the affected Windows selection passed 85/89 with four existing explicit prerequisites skipped and zero failures. All three real disposable installer lifetime/control tests, privacy refusal, and native maintenance ACL construction passed.

The final focused selection passed 6/6 with zero skips: exact-host cases, immutable environment checks, a raw poisoned-module negative control, direct and managed native SHA-256/ACL results, an actual compatible custom module override, launch bindings and the real Python OCR adapter's subprocess contract. The OCR contract mocks its subprocess; native OCR recognition is not claimed. [Source hashes and receipts](evidence/2026-10-26/powershell-module-environment/acceptance.json) bind the exact tested files.

Combined final Windows/Mac qualification and installed delivery remain separate. No live agent, protected maintenance executor, OS policy, executable allowlist or owner Stop/privacy setting was changed by this slice.
