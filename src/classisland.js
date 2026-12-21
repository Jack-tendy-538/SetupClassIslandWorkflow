const apiBaseUrl = 'https://api.github.com/repos/ClassIsland/ClassIsland'

async function requestJson(url, token) {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28'
    }
  })

  if (!response.ok) {
    throw new Error(
      `GitHub API request failed with ${response.status} ${response.statusText}. Ensure github-token can read Actions artifacts in ClassIsland/ClassIsland.`
    )
  }

  return response.json()
}

export async function getCommitSha(ref, token) {
  const commit = await requestJson(
    `${apiBaseUrl}/commits/${encodeURIComponent(ref)}`,
    token
  )

  if (!commit.sha) {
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
