import { jest } from '@jest/globals'
import {
  findMatchingArtifact,
  getCommitSha,
  getLatestReleaseAsset
} from '../src/classisland.js'

describe('ClassIsland artifact lookup', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('resolves a ref to its commit SHA', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ sha: 'abc123' }), { status: 200 })
      )

    await expect(getCommitSha('feature/plugin-dev', 'token')).resolves.toBe(
      'abc123'
    )

    expect(fetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/ClassIsland/ClassIsland/commits/feature%2Fplugin-dev',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer token'
        })
      })
    )
  })

  it('selects a non-expired artifact built from the exact commit', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          artifacts: [
            {
              id: 1,
              name: 'app',
              expired: false,
              workflow_run: { head_sha: 'older-commit' }
            },
            {
              id: 2,
              name: 'other-app',
              expired: false,
              workflow_run: { head_sha: 'target-commit' }
            },
            {
              id: 3,
              name: 'app',
              expired: true,
              workflow_run: { head_sha: 'target-commit' }
            },
            {
              id: 4,
              name: 'app',
              expired: false,
              workflow_run: { head_sha: 'target-commit' }
            }
          ]
        }),
        { status: 200 }
      )
    )

    await expect(
      findMatchingArtifact('target-commit', 'app', 'token')
    ).resolves.toMatchObject({ id: 4 })
  })

  it('returns no artifact when the commit has no matching build', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ artifacts: [] }), { status: 200 })
      )

    await expect(
      findMatchingArtifact('target-commit', 'app', 'token')
    ).resolves.toBeUndefined()
  })

  it('reports API permission errors instead of hiding them', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('', { status: 403, statusText: 'Forbidden' })
      )

    await expect(getCommitSha('master', 'token')).rejects.toThrow(
      'GitHub API request failed with 403 Forbidden'
    )
  })

  it('finds a named asset in the latest stable release without a token', async () => {
    jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          tag_name: '2.1.0.1',
          assets: [
            {
              name: 'ClassIsland_app_windows_x64_full_folder.zip',
              browser_download_url: 'https://example.test/classisland.zip'
            }
          ]
        }),
        { status: 200 }
      )
    )

    await expect(
      getLatestReleaseAsset('ClassIsland_app_windows_x64_full_folder.zip')
    ).resolves.toMatchObject({
      tag_name: '2.1.0.1',
      browser_download_url: 'https://example.test/classisland.zip'
    })

    expect(fetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/ClassIsland/ClassIsland/releases/latest',
      expect.objectContaining({
        headers: expect.not.objectContaining({
          Authorization: expect.anything()
        })
      })
    )
  })

  it('returns no asset when there is no latest release', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('', { status: 404, statusText: 'Not Found' })
      )

    await expect(getLatestReleaseAsset('missing.zip')).resolves.toBeUndefined()
  })
})
