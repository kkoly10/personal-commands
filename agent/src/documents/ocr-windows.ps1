param([Parameter(Mandatory=$true)][string]$Request)
$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue'
[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false)
try {
 Add-Type -AssemblyName System.Runtime.WindowsRuntime
 $null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
 $null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
 $null=[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
 $null=[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]
 $null=[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime]
 $null=[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime]
 $null=[Windows.Media.Ocr.OcrResult,Windows.Foundation,ContentType=WindowsRuntime]
 $c=Get-Content -LiteralPath $Request -Raw -Encoding UTF8|ConvertFrom-Json
 $languages=@([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages|ForEach-Object {$_.LanguageTag})
 if($c.action -eq 'status'){@{available=($languages.Count -gt 0);engine='windows-media-ocr';languages=$languages;confidenceAvailable=$false}|ConvertTo-Json -Compress;exit 0}
 if($c.action -ne 'recognize'){throw 'DOCUMENT_OCR_REQUEST_INVALID'}
 if($languages -notcontains $c.language){throw 'DOCUMENT_OCR_LANGUAGE_UNAVAILABLE'}
 $asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object {$_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|Select-Object -First 1)
 function Await-Result($operation,[Type]$type){$task=$asTask.MakeGenericMethod($type).Invoke($null,@($operation));if(-not $task.Wait(20000)){throw 'DOCUMENT_OCR_TIMEOUT'};return $task.Result}
 $file=Await-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync([IO.Path]::GetFullPath($c.image))) ([Windows.Storage.StorageFile])
 $stream=Await-Result ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
 try {
  $decoder=Await-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $w=[int]$decoder.PixelWidth;$h=[int]$decoder.PixelHeight
  if($w -lt 1 -or $h -lt 1 -or ([long]$w*$h) -gt 16000000 -or $w -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or $h -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension){throw 'DOCUMENT_OCR_PIXEL_LIMIT'}
  $bitmap=Await-Result ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  try {
   $engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new([string]$c.language))
   if(-not $engine){throw 'DOCUMENT_OCR_BACKEND_UNAVAILABLE'}
   $result=Await-Result ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult]);$lines=@();$recognizedLines=@($result.Lines);$detectedLines=$recognizedLines.Length;$truncated=[bool]($detectedLines -gt 2000)
   foreach($line in @($recognizedLines|Select-Object -First 2000)){
    $boxes=@($line.Words|ForEach-Object {$_.BoundingRect});$left=($boxes|ForEach-Object {$_.X}|Measure-Object -Minimum).Minimum;$top=($boxes|ForEach-Object {$_.Y}|Measure-Object -Minimum).Minimum;$right=($boxes|ForEach-Object {$_.X+$_.Width}|Measure-Object -Maximum).Maximum;$bottom=($boxes|ForEach-Object {$_.Y+$_.Height}|Measure-Object -Maximum).Maximum
    $text=[string]$line.Text;if($text.Length -gt 4000){$text=$text.Substring(0,4000);$truncated=$true}
    $words=@();foreach($word in $line.Words){$b=$word.BoundingRect;$words+=@{text=[string]$word.Text;confidence=$null;bounds=@(($b.X/$w),($b.Y/$h),($b.Width/$w),($b.Height/$h))}}
    $lines+=@{text=$text;confidence=$null;bounds=@(($left/$w),($top/$h),(($right-$left)/$w),(($bottom-$top)/$h));words=$words;alternatives=@()}
   }
   @{engine='windows-media-ocr';language=$c.language;width=$w;height=$h;lines=$lines;truncated=[bool]$truncated;detectedLines=[int]$detectedLines;textAngle=$result.TextAngle}|ConvertTo-Json -Depth 9 -Compress
  }finally{if($bitmap){$bitmap.Dispose()}}
 }finally{$stream.Dispose()}
}catch{$code=[string]$_.Exception.Message;if($code -notmatch '^DOCUMENT_[A-Z_]+$'){$code='DOCUMENT_OCR_FAILED'};@{error=@{code=$code}}|ConvertTo-Json -Compress;exit 1}
