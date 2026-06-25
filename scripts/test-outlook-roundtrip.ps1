# Live Outlook COM round-trip test: send a message to self, locate it, then run
# the exact GetItemFromID -> Delete the app uses, and verify it leaves the Inbox.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$outlook = New-Object -ComObject Outlook.Application
$namespace = $outlook.GetNamespace("MAPI")
try { $namespace.Logon($null, $null, $false, $false) } catch {}

# Diagnostics: confirm we are attached to the real, logged-in profile
$acctCount = 0
try { $acctCount = [int]$outlook.Session.Accounts.Count } catch {}
$inboxCount = 0
try { $inboxCount = [int]$namespace.GetDefaultFolder(6).Items.Count } catch {}
Write-Host "Accounts: $acctCount  InboxItems: $inboxCount"

# Resolve my own SMTP address (Accounts is the most reliable source)
$me = ""
try { $me = [string]$outlook.Session.Accounts.Item(1).SmtpAddress } catch {}
if ([string]::IsNullOrWhiteSpace($me)) { try { $me = [string]$namespace.CurrentUser.AddressEntry.GetExchangeUser().PrimarySmtpAddress } catch {} }
if ([string]::IsNullOrWhiteSpace($me)) { try { $me = [string]$namespace.CurrentUser.Address } catch {} }
Write-Host "Self address: $me"
if ([string]::IsNullOrWhiteSpace($me)) { Write-Host "FAIL: could not resolve self address; is Outlook open and signed in?"; exit 1 }

$stamp = (Get-Date).ToString("HHmmss")
$subject = "MAD ROUNDTRIP TEST $stamp"

# 1) Send to self
$mail = $outlook.CreateItem(0)
$mail.To = $me
$mail.Subject = $subject
$mail.Body = "Automated round-trip test body. Safe to delete."
$mail.Send()
Write-Host "STEP1 sent: $subject"

# 2) Poll Inbox for arrival (up to 60s)
$inbox = $namespace.GetDefaultFolder(6)
$found = $null
for ($i = 0; $i -lt 30; $i++) {
  Start-Sleep -Seconds 2
  try { $namespace.SendAndReceive($false) } catch {}
  $items = $inbox.Items
  $items.Sort("[ReceivedTime]", $true)
  $m = $items.GetFirst()
  $scan = 0
  while ($null -ne $m -and $scan -lt 40) {
    if ($m.Class -eq 43 -and [string]$m.Subject -eq $subject) { $found = $m; break }
    $m = $items.GetNext(); $scan++
  }
  if ($null -ne $found) { break }
}
if ($null -eq $found) { Write-Host "STEP2 FAIL: message did not arrive in Inbox"; exit 1 }

$entryId = [string]$found.EntryID
Write-Host "STEP2 arrived. EntryID length: $($entryId.Length)"

# 3) Re-resolve exactly like the app's delete does
$resolved = $namespace.GetItemFromID($entryId)
Write-Host "STEP3 GetItemFromID subject: $([string]$resolved.Subject)"
Write-Host "STEP3 parent folder: $([string]$resolved.Parent.Name)"

# 4) Delete and verify it left the Inbox
$resolved.Delete()
Start-Sleep -Seconds 2
$still = $false
$items2 = $inbox.Items
$m2 = $items2.GetFirst(); $scan2 = 0
while ($null -ne $m2 -and $scan2 -lt 60) {
  if ($m2.Class -eq 43 -and [string]$m2.Subject -eq $subject) { $still = $true; break }
  $m2 = $items2.GetNext(); $scan2++
}
if ($still) { Write-Host "STEP4 RESULT: STILL IN INBOX (delete did not work)" }
else { Write-Host "STEP4 RESULT: removed from Inbox (delete worked)" }

# 5) Check Deleted Items
$deleted = $namespace.GetDefaultFolder(3)
$inDeleted = $false
$d = $deleted.Items.GetFirst(); $scan3 = 0
while ($null -ne $d -and $scan3 -lt 60) {
  if ($d.Class -eq 43 -and [string]$d.Subject -eq $subject) { $inDeleted = $true; break }
  $d = $deleted.Items.GetNext(); $scan3++
}
Write-Host "STEP5 in Deleted Items: $inDeleted"
Write-Host "DONE"
