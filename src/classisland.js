const apiBaseUrl = 'https://api.github.com/repos/ClassIsland/ClassIsland'

async function requestJson(url, token = '') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  if (token) headers.Authorization = `Bearer ${token}`

  const response = await fetch(url, {
    headers
  })

  if (response.status === 404) return undefined
  if (!response.ok) {
    throw new Error(
      `GitHub API request failed with ${response.status} ${response.statusText}.`
    )
  }

  return response.json()
}

export async function getCommitSha(ref, token) {
  const commit = await requestJson(
    `${apiBaseUrl}/commits/${encodeURIComponent(ref)}`,
    token
  )

  if (!commit?.sha) {
    throw new Error(`GitHub did not return a commit SHA for ref "${ref}".`)
  }

  return commit.sha
}

export async function findMatchingArtifact(commitSha, artifactName, token) {
  for (let page = 1; ; page += 1) {
    const result = await requestJson(
      `${apiBaseUrl}/actions/artifacts?per_page=100&page=${page}`,
      token
    )
    const artifacts = result.artifacts || []
    const matchingArtifact = artifacts.find(
      (artifact) =>
        artifact.name === artifactName &&
        !artifact.expired &&
        artifact.workflow_run?.head_sha === commitSha
    )

    if (matchingArtifact) return matchingArtifact
    if (artifacts.length < 100) return undefined
  }
}

export async function getLatestReleaseAsset(assetName, token = '') {
  const release = await requestJson(`${apiBaseUrl}/releases/latest`, token)
  if (!release) return undefined

  const asset = release.assets?.find((item) => item.name === assetName)
  if (!asset) return undefined

  return {
    ...asset,
    tag_name: release.tag_name
  }
}
