param([Parameter(Mandatory=$true)][string]$ReceiptPath,[Parameter(Mandatory=$true)][string]$Title,[switch]$Modal)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$form=New-Object Windows.Forms.Form
$form.Text=$Title
$form.Width=520
$form.Height=250
$form.StartPosition='CenterScreen'
$fixtureInput=New-Object Windows.Forms.TextBox
$fixtureInput.AccessibleName='Fixture input'
$fixtureInput.Name='FixtureInput'
$fixtureInput.Left=20
$fixtureInput.Top=20
$fixtureInput.Width=450
$reconnect=New-Object Windows.Forms.Button
$reconnect.Text='Reconnect'
$reconnect.Left=20
$reconnect.Top=65
$reconnect.Width=160
$reconnect.Height=45
$reconnect.Add_Click({
 $entry=@{action='reconnect';text=$fixtureInput.Text}|ConvertTo-Json -Compress
 [IO.File]::AppendAllText($ReceiptPath,$entry+[Environment]::NewLine)
})
$form.Controls.Add($fixtureInput)
$form.Controls.Add($reconnect)
$form.AcceptButton=$reconnect
if($Modal){
 $form.Add_Shown({
  $result=[Windows.Forms.MessageBox]::Show($form,'Disposable owned confirmation.','PC owned confirmation',[Windows.Forms.MessageBoxButtons]::OKCancel)
  $entry=@{action='modal';result=[string]$result}|ConvertTo-Json -Compress
  [IO.File]::AppendAllText($ReceiptPath,$entry+[Environment]::NewLine)
 })
}
[void]$form.ShowDialog()
