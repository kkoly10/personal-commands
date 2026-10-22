param([Parameter(Mandatory=$true)][string]$Request)
$ErrorActionPreference='Stop'
$c=Get-Content -LiteralPath $Request -Raw -Encoding UTF8 | ConvertFrom-Json
if($c.action -notin @('recalculate','create-pivots','pdf')){throw 'OFFICE_RENDER_ACTION'}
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
  if($c.action -eq 'create-pivots'){
   if(-not $c.pivots -or $c.pivots.Count -gt 12){throw 'OFFICE_PIVOT_REQUEST'}
   $functions=@{sum=-4157;count=-4112;average=-4106;min=-4139;max=-4136}
   foreach($spec in $c.pivots){
    $sourceSheet=$d.Worksheets.Item([string]$spec.source.sheet);$targetSheet=$d.Worksheets.Item([string]$spec.target.sheet)
    if($sourceSheet.Name -eq $targetSheet.Name -or $a.WorksheetFunction.CountA($targetSheet.UsedRange) -gt 0){throw 'OFFICE_PIVOT_TARGET_NOT_EMPTY'}
    $source="'"+$sourceSheet.Name.Replace("'","''")+"'!"+$sourceSheet.Range([string]$spec.source.range).Address($true,$true,1)
    $cache=$d.PivotCaches().Create(1,$source);$cache.RefreshOnFileOpen=$false
    $pivot=$cache.CreatePivotTable($targetSheet.Range([string]$spec.target.cell),[string]$spec.name);$pivot.ManualUpdate=$true;$pivot.RowGrand=$true;$pivot.ColumnGrand=$true;$pivot.PreserveFormatting=$true;$pivot.SaveData=$true;$pivot.SubtotalHiddenPageItems=$false
    $position=0
    foreach($name in $spec.rows){$field=$pivot.PivotFields().Item([string]$name);$field.Orientation=1;$position++;$field.Position=$position;$field.Subtotals=@($false,$false,$false,$false,$false,$false,$false,$false,$false,$false,$false,$false)}
    $position=0
    foreach($name in $spec.columns){$field=$pivot.PivotFields().Item([string]$name);$field.Orientation=2;$position++;$field.Position=$position;$field.Subtotals=@($false,$false,$false,$false,$false,$false,$false,$false,$false,$false,$false,$false)}
    foreach($measure in $spec.values){if(-not $functions.ContainsKey([string]$measure.function)){throw 'OFFICE_PIVOT_FUNCTION'};[void]$pivot.AddDataField($pivot.PivotFields().Item([string]$measure.field),[string]$measure.caption,[int]$functions[[string]$measure.function])}
    $position=0
    foreach($filter in $spec.filters){
     $field=$pivot.PivotFields().Item([string]$filter.field);$field.Orientation=3;$position++;$field.Position=$position;$field.EnableMultiplePageItems=$true
     $include=@($filter.include|ForEach-Object {if($null -eq $_){'(blank)'}elseif($_ -is [bool]){$_.ToString().ToUpperInvariant()}else{[Convert]::ToString($_,[Globalization.CultureInfo]::InvariantCulture)}})
     $items=@($field.PivotItems());$selected=@($items|Where-Object {$include -ccontains [string]$_.Name});if(-not $selected.Count){throw 'OFFICE_PIVOT_FILTER_EMPTY'}
     foreach($item in $selected){$item.Visible=$true};foreach($item in $items){if($include -cnotcontains [string]$item.Name){$item.Visible=$false}}
    }
    $pivot.RowAxisLayout(1);$pivot.ManualUpdate=$false;[void]$pivot.RefreshTable()
   }
   $a.CalculateFullRebuild();$d.SaveAs($outputPath,51)
  }elseif($c.action -eq 'recalculate'){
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
