import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

describe('authoriseDataView', () => {
  const script = readFileSync(resolve('public/DataView.js'), 'utf8');

  function setup(response: unknown, userRefID = 'ref@1', button: object | null = {}) {
    const table = { style: { filter: 'blur(10px)', display: 'none' } };
    const elements: Record<string, unknown> = {
      authoriseDataViewButton: button,
      userRefID: { textContent: userRefID },
      userDataTable: table,
    };
    const fetch = jest.fn().mockResolvedValue(response);
    const console = { log: jest.fn(), error: jest.fn() };
    const run = () => runInNewContext(`${script}\nauthoriseDataView()`, {
      document: { getElementById: (id: string) => elements[id] },
      fetch,
      console,
    });
    return { run, fetch, table, console };
  }

  it('reveals the data table after a successful response', async () => {
    const json = jest.fn().mockResolvedValue({
      ipInfo: { lastLoginIp: '127.0.0.1', lastLoginDate: '2026-01-01', knownIpHashes: ['hash|date'] },
    });
    const { run, fetch, table } = setup({ ok: true, json });

    await run();

    expect(fetch).toHaveBeenCalledWith('/auth/user/ip-info');
    expect(json).toHaveBeenCalledTimes(1);
    expect(table.style).toEqual({ filter: 'none', display: 'block' });
  });

  it('keeps the data table hidden when the request fails', async () => {
    const { run, table, console } = setup({ ok: false });

    await run();

    expect(table.style).toEqual({ filter: 'blur(10px)', display: 'none' });
    expect(console.error).toHaveBeenCalledWith('Error fetching IP:', 'Failed to fetch auth data');
  });

  it.each([
    ['', {}],
    ['ref@1', null],
  ])('does not request data without a reference or button', async (reference, button) => {
    const { run, fetch } = setup({ ok: true }, reference, button);

    await run();

    expect(fetch).not.toHaveBeenCalled();
  });
});
