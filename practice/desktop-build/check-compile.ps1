#Requires -Version 5.1
# Compile the installed C# source using the same flags as AkronUiaHelper.ps1.
# Do not load the output assembly, invoke a helper entry point or grant access.
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'This check requires Windows PowerShell 5.1 x64.'
}
$source = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\native\computer-helper-win\AkronWinHelper.cs')).ProviderPath
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, WindowsBase, System.Drawing, System.Windows.Forms, System.Web.Extensions
$cp = New-Object System.CodeDom.Compiler.CompilerParameters
$cp.GenerateInMemory = $false
$cp.GenerateExecutable = $false
$cp.CompilerOptions = '/unsafe /optimize+'
$names = 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions', 'UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'
foreach ($a in [AppDomain]::CurrentDomain.GetAssemblies()) {
    if ($names -contains $a.GetName().Name) { [void]$cp.ReferencedAssemblies.Add($a.Location) }
}
$provider = New-Object Microsoft.CSharp.CSharpCodeProvider
$output = Join-Path ([IO.Path]::GetTempPath()) ('Glint-compile-' + [Guid]::NewGuid().ToString('N') + '.dll')
$cp.OutputAssembly = $output
try {
    $result = $provider.CompileAssemblyFromFile($cp, [string[]]@($source))
    if ($result.Errors.HasErrors -or $result.NativeCompilerReturnValue -ne 0 -or -not (Test-Path -LiteralPath $output -PathType Leaf)) {
        foreach ($issue in $result.Errors) { Write-Warning $issue.ToString() }
        throw 'Windows helper compilation failed.'
    }
} finally {
    $provider.Dispose()
    if (Test-Path -LiteralPath $output -PathType Leaf) { [IO.File]::Delete($output) }
}
