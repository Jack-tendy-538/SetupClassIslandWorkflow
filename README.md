# Setup ClassIsland

A JavaScript GitHub Action that prepares a Windows ClassIsland plugin
development environment. It first looks for a non-expired ClassIsland Actions
artifact built from the exact selected commit (when a token is provided), then
uses the matching folder ZIP from the latest stable release, and finally builds
the selected ref from source if neither download is available.

The action sets `ClassIsland_DebugBinaryFile` and
`ClassIsland_DebugBinaryDirectory` for subsequent steps. It currently supports
Windows runners only.

## Usage

```yaml
jobs:
  build-plugin:
    runs-on: windows-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v6

      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: 8.0.x

      - name: Set up ClassIsland
        id: classisland
        uses: Jack-tendy-538/SetupClassIslandWorkflow@v1
        with:
          ref: master
          artifact-name: out_app_windows_x64_full_folder
          release-asset-name: ClassIsland_app_windows_x64_full_folder.zip
          github-token: ${{ secrets.CLASSISLAND_READ_TOKEN }}

      - name: Build plugin
        run: dotnet build
```

`github-token` is optional. To use Actions artifacts, provide a token that can
read `contents` and `actions` in `ClassIsland/ClassIsland`. Without a token, or
if no unexpired artifact exists for the exact commit, the action tries to
download the named ZIP from the latest stable release. Public release metadata
and assets do not require a token. If that release or asset is unavailable, the
action builds from the requested `ref`; this fallback requires the .NET 8 SDK.

The latest stable release may not correspond to the requested `ref`. If your
plugin must target a particular ClassIsland version, set `ref` to that version
and provide an artifact for it, or use a corresponding release asset name.

Available outputs are `binary-file`, `binary-directory`, `commit-sha`,
`artifact-used`, `release-used`, and `release-tag`. The binary directory is also
exported through the two environment variables above. `commit-sha` is populated
for an artifact or source build; `release-tag` identifies the downloaded
release.

## Inputs

| Input                | Default                                       | Description                                             |
| -------------------- | --------------------------------------------- | ------------------------------------------------------- |
| `ref`                | `master`                                      | ClassIsland branch, tag, or commit                      |
| `artifact-name`      | `out_app_windows_x64_full_folder`             | Exact Actions artifact name                             |
| `release-asset-name` | `ClassIsland_app_windows_x64_full_folder.zip` | Exact ZIP asset name in the latest stable release       |
| `github-token`       | —                                             | Token with read access to ClassIsland Actions artifacts |

Artifacts are selected only when their workflow run's commit SHA exactly matches
the resolved `ref`; an artifact from a different or expired build is never used.
Release ZIPs are the published application folder, not GitHub Actions artifacts.
