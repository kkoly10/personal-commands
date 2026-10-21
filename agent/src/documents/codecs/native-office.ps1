param([Parameter(Mandatory=$true)][string]$Request)
$ErrorActionPreference='Stop'
$c=Get-Content -LiteralPath $Request -Raw -Encoding UTF8 | ConvertFrom-Json
if($c.action -notin @('recalculate','pdf')){throw 'OFFICE_RENDER_ACTION'}
$inputPath=[IO.Path]::GetFullPath($c.input)
$outputPath=[IO.Path]::GetFullPath($c.output)
if(-not (Test-Path -LiteralPath $inputPath -PathType Leaf) -or (Test-Path -LiteralPath $outputPath)){throw 'OFFICE_RENDER_INPUT_OR_COLLISION'}
$a=$null;$d=$null;$owned=$false;$isWord=[IO.Path]::GetExtension($inputPath) -eq '.docx'
try {
 if($isWord){
  # Reuse an interactive Word instance without changing its global settings,
  # saving its other documents, or quitting an application the user owns.
  try{$a=[Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application')}catch{$a=New-Object -ComObject Word.Application;$owned=$true}
  $d=$a.Documents.Open($inputPath,$false,$true,$false)
  $d.ExportAsFixedFormat($outputPath,17)
 }elseif([IO.Path]::GetExtension($inputPath) -eq '.xlsx'){
  $a=New-Object -ComObject Excel.Application;$owned=$true
  $a.Visible=$false;$a.DisplayAlerts=$false;$a.AutomationSecurity=3;$a.EnableEvents=$false
  $d=$a.Workbooks.Open($inputPath,0,$false)
  if($c.action -eq 'recalculate'){
   $a.CalculateFullRebuild()
   foreach($s in $d.Worksheets){foreach($p in $s.PivotTables()){[void]$p.PivotCache().Refresh();[void]$p.RefreshTable()}}
   $d.SaveAs($outputPath,51)
  }else{$d.ExportAsFixedFormat(0,$outputPath)}
 }else{throw 'OFFICE_RENDER_FORMAT'}
 if(-not (Test-Path -LiteralPath $outputPath -PathType Leaf)){throw 'OFFICE_RENDER_OUTPUT_ABSENT'}
 @{ok=$true;nativeMicrosoft=$true;version=[string]$a.Version;action=$c.action;bytes=(Get-Item -LiteralPath $outputPath).Length}|ConvertTo-Json -Compress
}finally{
 if($d){try{$d.Close($false)}catch{};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($d)}
 if($a){
  try{if($owned -and (($isWord -and $a.Documents.Count -eq 0) -or (-not $isWord -and $a.Workbooks.Count -eq 0))){$a.Quit()}}catch{}
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($a)
 }
 [GC]::Collect();[GC]::WaitForPendingFinalizers()
}
