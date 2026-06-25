# Live test of the reply/respond COM path (the app's create_outlook_draft uses
# $source.Reply()). Sends to self, drafts a reply, verifies the draft, cleans up.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace("MAPI")
try { $namespace.Logon($null, $null, $false, $false) } catch {}

$me = ""
try { $me = [string]$outlook.Session.Accounts.Item(1).SmtpAddress } catch {}
if ([string]::IsNullOrWhiteSpace($me)) { Write-Host "FAIL: no self address"; exit 1 }
Write-Host "Self: $me"

$stamp = (Get-Date).ToString("HHmmss")
$subject = "MAD REPLY TEST $stamp"

# Send to self
$m = $outlook.CreateItem(0)
$m.To = $me; $m.Subject = $subject; $m.Body = "Original body for reply test."
$m.Send()
Write-Host "Sent: $subject"

# Wait for arrival
$inbox = $namespace.GetDefaultFolder(6)
$src = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try { $namespace.SendAndReceive($false) } catch {}
  $items = $inbox.Items; $items.Sort("[ReceivedTime]", $true)
  $x = $items.GetFirst(); $n = 0
  while ($null -ne $x -and $n -lt 40) {
    if ($x.Class -eq 43 -and [string]$x.Subject -eq $subject) { $src = $x; break }
    $x = $items.GetNext(); $n++
  }
  if ($null -ne $src) { break }
}
if ($null -eq $src) { Write-Host "FAIL: original did not arrive"; exit 1 }
Write-Host "Arrived. Building reply via .Reply()..."

# Reply path (mirrors create_outlook_draft)
$reply = $src.Reply()
$reply.Body = "This is an automated test reply." + "`r`n`r`n" + $reply.Body
$reply.Save()
$replySubject = [string]$reply.Subject
Write-Host "Reply draft saved. Subject: $replySubject"

# Verify it exists in Drafts (folder 16)
$drafts = $namespace.GetDefaultFolder(16)
$foundDraft = $null
$d = $drafts.Items.GetFirst(); $n2 = 0
while ($null -ne $d -and $n2 -lt 60) {
  if ([string]$d.Subject -eq $replySubject) { $foundDraft = $d; break }
  $d = $drafts.Items.GetNext(); $n2++
}
Write-Host ("Reply draft present in Drafts: " + ($null -ne $foundDraft))

# Cleanup: delete the draft and the original
if ($null -ne $foundDraft) { $foundDraft.Delete() }
$src.Delete()
Write-Host "Cleaned up draft + original."
Write-Host "DONE"
