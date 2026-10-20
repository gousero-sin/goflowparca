import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetCache, assetPathOf, communityDragonUrl, contentType, isSafeAssetPath } from '../src/main/data/assets';

describe('asset paths', () => {
  it('serves only images under the client game data', () => {
    expect(isSafeAssetPath('/lol-game-data/assets/v1/champion-icons/103.png')).toBe(true);
    expect(isSafeAssetPath('/lol-game-data/assets/ASSETS/Items/Icons2D/3089_Mage_T3_RabadonsDeathcap.png')).toBe(true);
    expect(isSafeAssetPath('/lol-game-data/assets/../../lol-login/v1/session.png')).toBe(false);
    expect(isSafeAssetPath('/lol-summoner/v1/current-summoner')).toBe(false);
    expect(isSafeAssetPath('/lol-game-data/assets/v1/champion-summary.json')).toBe(false);
    expect(assetPathOf('parca://asset/lol-game-data/assets/v1/profile-icons/29.jpg')).toBe('/lol-game-data/assets/v1/profile-icons/29.jpg');
    expect(assetPathOf('parca://other/lol-game-data/assets/v1/profile-icons/29.jpg')).toBeNull();
    expect(assetPathOf('https://asset/lol-game-data/assets/v1/profile-icons/29.jpg')).toBeNull();
    expect(contentType('/x/y.jpg')).toBe('image/jpeg');
  });

  it('maps client paths to CommunityDragon, lower case', () => {
    expect(communityDragonUrl('/lol-game-data/assets/v1/perk-images/Styles/Domination/Electrocute/Electrocute.png'))
      .toBe('https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/perk-images/styles/domination/electrocute/electrocute.png');
  });
});

describe('AssetCache', () => {
  let directory = '';
  afterEach(async () => { if (directory) await rm(directory, { recursive: true, force: true }); });

  it('asks the client first, then the web, and keeps each icon on disk', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'parca-assets-'));
    const calls: string[] = [];
    const client = async (asset: string) => { calls.push(`client:${asset}`); return asset.endsWith('103.png') ? Buffer.from('ahri') : null; };
    const web = async (url: string) => { calls.push(`web:${url.split('/').pop()}`); return Buffer.from('web'); };
    const cache = new AssetCache(directory, client, web);
    expect((await cache.get('/lol-game-data/assets/v1/champion-icons/103.png'))?.toString()).toBe('ahri');
    expect((await cache.get('/lol-game-data/assets/v1/champion-icons/238.png'))?.toString()).toBe('web');
    expect(await cache.get('/lol-login/v1/session.png')).toBeNull();
    const again = new AssetCache(directory, async () => { throw new Error('offline'); }, async () => null);
    expect((await again.get('/lol-game-data/assets/v1/champion-icons/103.png'))?.toString()).toBe('ahri');
    expect(calls).toEqual(['client:/lol-game-data/assets/v1/champion-icons/103.png', 'client:/lol-game-data/assets/v1/champion-icons/238.png', 'web:238.png']);
  });

  it('shares one download between concurrent requests', async () => {
    directory = await mkdtemp(path.join(os.tmpdir(), 'parca-assets-'));
    let downloads = 0;
    const cache = new AssetCache(directory, async () => { downloads++; await new Promise(resolve => setTimeout(resolve, 5)); return Buffer.from('x'); }, async () => null);
    await Promise.all([1, 2, 3].map(() => cache.get('/lol-game-data/assets/v1/champion-icons/1.png')));
    expect(downloads).toBe(1);
  });
});
