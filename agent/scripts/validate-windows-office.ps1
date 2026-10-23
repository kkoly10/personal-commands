param([Parameter(Mandatory=$true)][string]$Root,[Parameter(Mandatory=$true)][string]$Nonce,[ValidateSet('All','Word','Excel')][string]$Component='All',[ValidatePattern('^native-office(?:-[a-z0-9-]+)?$')][string]$OutputName='native-office')
$ErrorActionPreference='Stop'
$Root=[IO.Path]::GetFullPath($Root)
if((Get-Content -LiteralPath (Join-Path $Root '.pc-qa-owner') -Raw).Trim() -ne $Nonce){throw 'OWNED_FIXTURE_REQUIRED'}
$output=Join-Path $Root $OutputName
if(Test-Path -LiteralPath $output){throw 'OWNED_OUTPUT_EXISTS'}
New-Item -ItemType Directory -Path $output | Out-Null
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class PcOfficeWindow { [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid); }
'@
function New-OwnedOffice([string]$ProgId,[string]$ProcessName){
 Write-Output ('PC_OFFICE_STAGE:acquire '+$ProgId) | Out-Host
 $existing=@(Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | ForEach-Object {$_.Id})
 $ownsApplication=$true
 if($ProgId -eq 'Word.Application'){
  try{$app=[Runtime.InteropServices.Marshal]::GetActiveObject($ProgId);$ownsApplication=$false}catch{$app=New-Object -ComObject $ProgId}
 }else{$app=New-Object -ComObject $ProgId}
 $ownedDocument=$null
 # Word exposes HWND on a document window, not Application. Create only our
 # blank document, then establish process ownership before changing app settings.
 if($ProgId -eq 'Word.Application'){if($ownsApplication){$app.Visible=$true};$ownedDocument=$app.Documents.Add();$ownedDocument.Activate();Write-Output 'PC_OFFICE_STAGE:owned_document_created' | Out-Host;$windowHandle=$ownedDocument.ActiveWindow.Hwnd}else{$windowHandle=$app.Hwnd}
 [uint32]$appPid=0
 [void][PcOfficeWindow]::GetWindowThreadProcessId([IntPtr]$windowHandle,[ref]$appPid)
 if(-not $appPid -or ($ownsApplication -and $existing -contains [int]$appPid)){if($ownedDocument){$ownedDocument.Close(0);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($ownedDocument)};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($app);throw 'OFFICE_INSTANCE_OWNERSHIP_UNVERIFIED'}
 return @{app=$app;pid=$appPid;version=[string]$app.Version;document=$ownedDocument;ownsApplication=$ownsApplication}
}
$results=@{nonce=$Nonce;output=$output;nativeMicrosoft=$true}
$excel=$null;$book=$null;$word=$null;$doc=$null
try {
 if($Component -ne 'Word'){
 $excel=New-OwnedOffice 'Excel.Application' 'EXCEL';$app=$excel.app
 $app.Visible=$false;$app.DisplayAlerts=$false;$app.AutomationSecurity=3
 $book=$app.Workbooks.Add();$data=$book.Worksheets.Item(1);$data.Name='Data'
 $regions=@(('Cotonou '+[char]0x00e0),'Quebec','Quebec',('Cotonou '+[char]0x00e0),'West','West')
 $units=@(2,3,0,-1,4,5);$rates=@(2.5,4.25,3.0,1.25,6.5,2.0)
 $expected=0.0;$values=New-Object 'object[,]' 7,4
 $values[0,0]='Region';$values[0,1]='Units';$values[0,2]='Rate';$values[0,3]='Amount'
 for($i=0;$i -lt 6;$i++){$values[($i+1),0]=$regions[$i];$values[($i+1),1]=$units[$i];$values[($i+1),2]=$rates[$i];$expected+=[Math]::Round(($units[$i]*$rates[$i]),2)}
 $data.Range('A1:D7').Value2=$values
 for($i=2;$i -le 7;$i++){$data.Range('D'+$i).Formula='=ROUND(B'+$i+'*C'+$i+',2)'}
 $data.Range('A1:D1').Font.Bold=$true;$data.Columns.Item(1).ColumnWidth=24;$data.Columns.Item(2).ColumnWidth=14;$data.Columns.Item(3).ColumnWidth=14;$data.Columns.Item(4).ColumnWidth=20
 $data.Range('C2:D7').NumberFormat='#,##0.00';$app.CalculateFullRebuild()
 $file=Join-Path $output 'delivery-pivot.xlsx';$book.SaveAs($file,51)
 $summary=$book.Worksheets.Add();$summary.Name='Summary';$summary.Range('A1').Value2='Delivery totals';$summary.Range('A1').Font.Bold=$true
 $source=$data.Range('A1:D7').Address($true,$true,1,$true)
 $cache=$book.PivotCaches().Create(1,$source)
 $pivot=$cache.CreatePivotTable($summary.Range('A3'),'OwnedDeliveryPivot')
 $pivot.PivotFields('Region').Orientation=1;$pivot.PivotFields('Region').Position=1
 [void]$pivot.AddDataField($pivot.PivotFields('Amount'),'Total amount',-4157)
 $summary.Columns.Item(1).ColumnWidth=26;$summary.Columns.Item(2).ColumnWidth=22;$summary.Range('B:B').NumberFormat='#,##0.00'
 $summary.PageSetup.PrintArea='$A$1:$B$12';$summary.PageSetup.Zoom=$false;$summary.PageSetup.FitToPagesWide=1;$summary.PageSetup.FitToPagesTall=1
 $initial=[double]$pivot.GetPivotData('Total amount').Value2
 if([Math]::Abs($initial-$expected) -gt 0.0000001){throw 'NATIVE_PIVOT_INITIAL_TOTAL'}
 $data.Range('B2').Value2=[double]5;$expectedChanged=$expected+7.5
 $app.CalculateFullRebuild();[void]$pivot.PivotCache().Refresh();[void]$pivot.RefreshTable()
 $changed=[double]$pivot.GetPivotData('Total amount').Value2
 if([Math]::Abs($changed-$expectedChanged) -gt 0.0000001){throw 'NATIVE_PIVOT_REFRESH_TOTAL'}
 $book.Save();$pdf=Join-Path $output 'delivery-pivot.pdf';$summary.ExportAsFixedFormat(0,$pdf)
 $book.Close($false);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($book);$book=$null
 $book=$app.Workbooks.Open($file,0,$true);$reopened=[double]$book.Worksheets.Item('Summary').PivotTables('OwnedDeliveryPivot').GetPivotData('Total amount').Value2
 if([Math]::Abs($reopened-$expectedChanged) -gt 0.0000001){throw 'NATIVE_PIVOT_REOPEN_TOTAL'}
 $results.excel=@{pid=$excel.pid;version=$excel.version;rows=6;expectedInitial=$expected;actualInitial=$initial;expectedChanged=$expectedChanged;actualChanged=$changed;reopened=$reopened;xlsx=$file;pdf=$pdf;formula=[string]$book.Worksheets.Item('Data').Range('D2').Formula;quantity=[double]$book.Worksheets.Item('Data').Range('B2').Value2;nativePivotCount=[int]$book.Worksheets.Item('Summary').PivotTables().Count}
 [IO.File]::WriteAllText((Join-Path $Root 'native-office-progress.json'),($results|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
 $book.Close($false);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($book);$book=$null
 if($app.Workbooks.Count -eq 0){$app.Quit()}
 [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app);$excel=$null
 }
 if($Component -ne 'Excel'){
 $word=New-OwnedOffice 'Word.Application' 'WINWORD';$app=$word.app
 if($word.ownsApplication){$app.DisplayAlerts=0;$app.AutomationSecurity=3}
 $doc=$word.document;$title='Delivery plan '+[char]0x00e0+' Cotonou';$doc.Content.Text=$title+"`r"+'Owned native Word export and actual reopen.'+"`r"
 Write-Output 'PC_OFFICE_STAGE:word_content_written' | Out-Host
 $doc.Paragraphs.Item(1).Range.Font.Bold=-1;$doc.Paragraphs.Item(1).Range.Font.Size=20
 $range=$doc.Range(($doc.Content.End-1),($doc.Content.End-1));$table=$doc.Tables.Add($range,3,2)
 $table.Cell(1,1).Range.Text='Service';$table.Cell(1,2).Range.Text='Slots';$table.Cell(2,1).Range.Text='Collection';$table.Cell(2,2).Range.Text='7';$table.Cell(3,1).Range.Text='Delivery';$table.Cell(3,2).Range.Text='9'
 [string]$docx=Join-Path $output 'delivery-plan.docx';[string]$pdf=Join-Path $output 'delivery-plan.pdf';[int]$docxFormat=16;$doc.SaveAs2([ref]$docx,[ref]$docxFormat);Write-Output 'PC_OFFICE_STAGE:word_docx_saved' | Out-Host;$doc.ExportAsFixedFormat($pdf,17);Write-Output 'PC_OFFICE_STAGE:word_pdf_exported' | Out-Host
 $doc.Close(0);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($doc);$doc=$null
 $doc=$app.Documents.Open($docx,$false,$true);$text=[string]$doc.Content.Text
 if(-not $text.Contains($title) -or -not $text.Contains('Collection') -or $doc.Tables.Count -ne 1){throw 'NATIVE_WORD_REOPEN'}
 $results.word=@{pid=$word.pid;version=$word.version;docx=$docx;pdf=$pdf;title=$title;tableCount=[int]$doc.Tables.Count;text=$text;titleBold=[int]$doc.Paragraphs.Item(1).Range.Font.Bold}
 $doc.Close(0);[void][Runtime.InteropServices.Marshal]::ReleaseComObject($doc);$doc=$null
 if($word.ownsApplication -and $app.Documents.Count -eq 0){$app.Quit()}
 [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app);$word=$null
 }
 $results.files=@(Get-ChildItem -LiteralPath $output -File | ForEach-Object {@{name=$_.Name;size=$_.Length;sha256=(Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()}})
 [IO.File]::WriteAllText((Join-Path $Root 'native-office-result.json'),($results|ConvertTo-Json -Depth 8),(New-Object Text.UTF8Encoding($false)))
 $results | ConvertTo-Json -Depth 8 -Compress
} finally {
 if($doc){try{$doc.Close(0)}catch{};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($doc)}
 if($book){try{$book.Close($false)}catch{};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($book)}
 if($word){try{if($word.ownsApplication -and $word.app.Documents.Count -eq 0){$word.app.Quit()}}catch{};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($word.app)}
 if($excel){try{if($excel.app.Workbooks.Count -eq 0){$excel.app.Quit()}}catch{};[void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel.app)}
 [GC]::Collect();[GC]::WaitForPendingFinalizers()
}
