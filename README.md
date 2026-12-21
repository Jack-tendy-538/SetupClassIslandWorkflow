# Setup ClassIsland

A JavaScript GitHub Action that prepares a Windows ClassIsland plugin
development environment. It first looks for a non-expired ClassIsland Actions
artifact built from the exact selected commit. If none exists, it checks out
that ref and runs ClassIsland's plugin development build script.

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
          github-token: ${{ secrets.CLASSISLAND_READ_TOKEN }}

      - name: Build plugin
        run: dotnet build
```

`github-token` is optional. To use artifacts, provide a token that can read
`contents` and `actions` in `ClassIsland/ClassIsland`. If omitted, or if no
unexpired artifact exists for the exact commit, the action builds from source.
The source-build fallback requires the .NET 8 SDK.

Available outputs are `binary-file`, `binary-directory`, `commit-sha`, and
`artifact-used`. The binary directory is also exported through the two
environment variables above.

## Inputs

| Input           | Default                           | Description                                             |
| --------------- | --------------------------------- | ------------------------------------------------------- |
| `ref`           | `master`                          | ClassIsland branch, tag, or commit                      |
| `artifact-name` | `out_app_windows_x64_full_folder` | Exact Actions artifact name                             |
| `github-token`  | —                                 | Token with read access to ClassIsland Actions artifacts |

Artifacts are selected only when their workflow run's commit SHA exactly matches
the resolved `ref`; an artifact from a different or expired build is never used.
