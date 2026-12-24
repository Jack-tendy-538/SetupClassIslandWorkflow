import * as core from '@actions/core'
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import {
  findMatchingArtifact,
  getCommitSha,
  getLatestReleaseAsset
} from './classisland.js'

const execFileAsync = promisify(execFile)
const repository = 'ClassIsland/ClassIsland'
const executableName = 'ClassIsland.Desktop.exe'

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      ...options,
      stdio: 'inherit',
      windowsHide: true
    })

    child.once('error', reject)
    child.once('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`${command} exited with code ${code}.`))
      }
    })
  })
}

async function findExecutable(directory) {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    throw error
  }

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)

    if (entry.isDirectory()) {
      const executable = await findExecutable(entryPath)
      if (executable) return executable
    } else if (entry.isFile() && entry.name === executableName) {
      return entryPath
    }
  }

  return undefined
}

async function extractZip(archivePath, destinationPath) {
  await mkdir(destinationPath, { recursive: true })
  await runCommand(
    'pwsh',
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Expand-Archive -LiteralPath $env:CLASSISLAND_ARCHIVE -DestinationPath $env:CLASSISLAND_DESTINATION -Force'
    ],
    {
      env: {
        ...process.env,
        CLASSISLAND_ARCHIVE: archivePath,
        CLASSISLAND_DESTINATION: destinationPath
      }
    }
  )
}

async function findZipFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const zipFiles = []

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name)

    if (entry.isDirectory()) {
      zipFiles.push(...(await findZipFiles(entryPath)))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.zip')) {
      zipFiles.push(entryPath)
    }
  }

  return zipFiles
}

async function resolveArtifactDirectory(artifactPath, workingDirectory) {
  const artifactDirectory = path.join(workingDirectory, 'artifact')
  const appDirectory = path.join(workingDirectory, 'app')
  await extractZip(artifactPath, artifactDirectory)

  let executable = await findExecutable(artifactDirectory)
  if (!executable) {
    const zipFiles = await findZipFiles(artifactDirectory)
    if (zipFiles.length !== 1) {
      throw new Error(
        `Expected one ClassIsland package ZIP in the artifact, found ${zipFiles.length}.`
      )
    }

    await extractZip(zipFiles[0], appDirectory)
    executable = await findExecutable(appDirectory)
  }

  if (!executable) {
    throw new Error(
      `${executableName} was not found in the downloaded artifact.`
    )
  }

  return executable
}

async function runSourceBuild(ref, workingDirectory) {
  const sourceDirectory = path.join(workingDirectory, 'source')

  core.info(`No matching artifact found. Building ClassIsland from ${ref}.`)
  await runCommand('git', [
    'clone',
    '--filter=blob:none',
    '--no-checkout',
    `https://github.com/${repository}.git`,
    sourceDirectory
  ])
  await runCommand('git', ['checkout', '--detach', ref], {
    cwd: sourceDirectory
  })

  try {
    const { stdout } = await execFileAsync('dotnet', ['--list-sdks'])
    if (!stdout.split(/\r?\n/).some((line) => /^\s*8\./.test(line))) {
      throw new Error(
        'The .NET 8 SDK is required for the source-build fallback. Add actions/setup-dotnet with version 8.0.x before this action.'
      )
    }
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        'The .NET SDK is required for the source-build fallback. Add actions/setup-dotnet with version 8.0.x before this action.'
      )
    }
    throw error
  }

  await runCommand(
    'pwsh',
    [
      '-NoLogo',
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      path.join(sourceDirectory, 'tools', 'plugin', 'build.ps1')
    ],
    { cwd: sourceDirectory }
  )

  const executable = await findExecutable(
    path.join(sourceDirectory, 'ClassIsland.Desktop', 'bin', 'Debug')
  )
  if (!executable) {
    throw new Error(
      'The ClassIsland build completed without producing ClassIsland.Desktop.exe.'
    )
  }

  return executable
}

async function downloadFile(url, token, destinationPath, digest) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`

  const response = await fetch(url, {
    headers
  })

  if (!response.ok) {
    throw new Error(
      `Download failed: GitHub returned ${response.status} ${response.statusText}.`
    )
  }

  const archive = Buffer.from(await response.arrayBuffer())
  if (digest) {
    const [algorithm, expectedDigest] = digest.split(':', 2)
    if (algorithm !== 'sha256') {
      throw new Error(`Unsupported artifact digest algorithm: ${algorithm}.`)
    }

    const actualDigest = createHash('sha256').update(archive).digest('hex')
    if (actualDigest !== expectedDigest) {
      throw new Error('Downloaded artifact failed its SHA-256 digest check.')
    }
  }

  await writeFile(destinationPath, archive)
  return destinationPath
}

export async function run() {
  try {
    if (process.platform !== 'win32') {
      throw new Error(
        'Setup ClassIsland currently requires a Windows runner (for example, windows-latest).'
      )
    }

    const ref = core.getInput('ref') || 'master'
    const artifactName =
      core.getInput('artifact-name') || 'out_app_windows_x64_full_folder'
    const releaseAssetName =
      core.getInput('release-asset-name') ||
      'ClassIsland_app_windows_x64_full_folder.zip'
    const token = core.getInput('github-token')
    const workingDirectory = await mkdtemp(
      path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'classisland-')
    )

    let executable
    let commitSha
    let artifactUsed = false
    let releaseUsed = false
    let releaseTag = ''

    if (token) {
      try {
        commitSha = await getCommitSha(ref, token)
        const artifact = await findMatchingArtifact(
          commitSha,
          artifactName,
          token
        )

        if (artifact) {
          core.info(
            `Downloading ${artifactName} for ClassIsland commit ${commitSha}.`
          )
          const archivePath = await downloadFile(
            `https://api.github.com/repos/${repository}/actions/artifacts/${artifact.id}/zip`,
            token,
            path.join(workingDirectory, 'artifact.zip'),
            artifact.digest
          )
          executable = await resolveArtifactDirectory(
            archivePath,
            workingDirectory
          )
          artifactUsed = true
        } else {
          core.info(
            `No unexpired ${artifactName} artifact exists for ${commitSha}.`
          )
        }
      } catch (error) {
        core.warning(
          `Could not use a ClassIsland Actions artifact: ${error.message}`
        )
      }
    } else {
      core.warning(
        'github-token was not provided; skipping Actions artifact lookup.'
      )
    }

    if (!executable) {
      try {
        const releaseAsset = await getLatestReleaseAsset(
          releaseAssetName,
          token
        )

        if (releaseAsset) {
          core.info(
            `Downloading ${releaseAssetName} from ClassIsland release ${releaseAsset.tag_name}.`
          )
          const archivePath = await downloadFile(
            releaseAsset.browser_download_url,
            '',
            path.join(workingDirectory, 'release.zip'),
            releaseAsset.digest
          )
          executable = await resolveArtifactDirectory(
            archivePath,
            workingDirectory
          )
          releaseUsed = true
          releaseTag = releaseAsset.tag_name
        } else {
          core.info(
            `No latest ClassIsland release asset named ${releaseAssetName} was found.`
          )
        }
      } catch (error) {
        core.warning(
          `Could not use a ClassIsland release asset: ${error.message}`
        )
      }
    }

    if (!executable) {
      executable = await runSourceBuild(ref, workingDirectory)
      const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
        cwd: path.join(workingDirectory, 'source')
      })
      commitSha = stdout.trim()
    }

    const binaryDirectory = path.dirname(executable)
    core.exportVariable('ClassIsland_DebugBinaryFile', executable)
    core.exportVariable('ClassIsland_DebugBinaryDirectory', binaryDirectory)
    core.setOutput('binary-file', executable)
    core.setOutput('binary-directory', binaryDirectory)
    core.setOutput('commit-sha', commitSha || '')
    core.setOutput('artifact-used', String(artifactUsed))
    core.setOutput('release-used', String(releaseUsed))
    core.setOutput('release-tag', releaseTag)
    core.info(
      `ClassIsland development environment is ready at ${binaryDirectory}.`
    )
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error))
  }
}
