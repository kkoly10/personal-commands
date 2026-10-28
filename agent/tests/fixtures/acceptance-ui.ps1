param([Parameter(Mandatory=$true)][string]$EffectPath,[ValidateSet('plain','credential','credential_echo_title','unlabelled_password')][string]$Mode='plain')
$ErrorActionPreference='Stop'
# Use Microsoft's installed WinForms assemblies. This fixture does not compile
# or load unsigned native code, alter App Control, or replace a product binary.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()
$form=New-Object Windows.Forms.Form
$form.Text='Personal Commands Acceptance Fixture';$form.Width=520;$form.Height=320
$recipientField=New-Object Windows.Forms.TextBox
$recipientField.AccessibleName='Acceptance text';$recipientField.Name='fixtureText';$recipientField.Left=30;$recipientField.Top=35;$recipientField.Width=400
if($Mode -eq 'unlabelled_password'){$recipientField.Text='owned public value'}
$password=New-Object Windows.Forms.TextBox
if($Mode -ne 'unlabelled_password'){$password.AccessibleName='Protected fixture'}
$password.UseSystemPasswordChar=$true;$password.Text='fixture-secret-never-return';$password.Left=30;$password.Top=200
if($Mode -eq 'credential_echo_title'){
 # Register after the initial value so fixture discovery keeps its fixed title.
 # Only disposable test text is reflected; the sidecar records a count, not text.
 $script:fixturePasswordChanges=0
 $password.Add_TextChanged({
  $script:fixturePasswordChanges++
  $form.Text='Personal Commands Password Echo: '+$password.Text
  [IO.File]::WriteAllText($EffectPath+'.password-changes',[string]$script:fixturePasswordChanges)
 })
}
$button=New-Object Windows.Forms.Button
$button.AccessibleName='Record fixture';$button.Text='Record fixture';$button.Left=30;$button.Top=90;$button.Width=180
$button.Add_Click({
 if($Mode -in @('credential','credential_echo_title')){
  $h=[Security.Cryptography.SHA256]::Create()
  try{$text=[BitConverter]::ToString($h.ComputeHash([Text.Encoding]::UTF8.GetBytes($password.Text))).Replace('-','').ToLowerInvariant()}finally{$h.Dispose()}
 }else{$text=$recipientField.Text}
 [IO.File]::WriteAllText($EffectPath,$text)
})
$duplicate1=New-Object Windows.Forms.Button
$duplicate1.Name='duplicateFirst';$duplicate1.AccessibleName='Duplicate';$duplicate1.Text='Duplicate';$duplicate1.Left=30;$duplicate1.Top=140
$duplicate2=New-Object Windows.Forms.Button
$duplicate2.Name='duplicateSecond';$duplicate2.AccessibleName='Duplicate';$duplicate2.Text='Duplicate';$duplicate2.Left=160;$duplicate2.Top=140
$duplicate1.Add_Click({[IO.File]::WriteAllText($EffectPath,'duplicate-first')})
$duplicate2.Add_Click({[IO.File]::WriteAllText($EffectPath,'duplicate-second')})
$menu=New-Object Windows.Forms.MenuStrip
$root=New-Object Windows.Forms.ToolStripMenuItem('Fixture')
$record=New-Object Windows.Forms.ToolStripMenuItem('Record menu')
$record.Add_Click({[IO.File]::WriteAllText($EffectPath,'menu-recorded')})
$nested=New-Object Windows.Forms.ToolStripMenuItem('Nested')
$nestedRecord=New-Object Windows.Forms.ToolStripMenuItem('Record nested')
$nestedRecord.Add_Click({[IO.File]::WriteAllText($EffectPath,'nested-recorded')})
[void]$nested.DropDownItems.Add($nestedRecord)
[void]$root.DropDownItems.Add($record);[void]$root.DropDownItems.Add($nested)
$menuDuplicate1=New-Object Windows.Forms.ToolStripMenuItem('Duplicate menu')
$menuDuplicate2=New-Object Windows.Forms.ToolStripMenuItem('Duplicate menu')
$menuDuplicate1.Add_Click({[IO.File]::WriteAllText($EffectPath,'wrong-menu-one')})
$menuDuplicate2.Add_Click({[IO.File]::WriteAllText($EffectPath,'wrong-menu-two')})
[void]$root.DropDownItems.Add($menuDuplicate1);[void]$root.DropDownItems.Add($menuDuplicate2);[void]$menu.Items.Add($root)
$form.MainMenuStrip=$menu;$form.Controls.AddRange(@($recipientField,$button,$duplicate1,$duplicate2,$password,$menu))
$form.Add_Shown({[void]$recipientField.Focus()})
try{[Windows.Forms.Application]::Run($form)}finally{$form.Dispose()}
