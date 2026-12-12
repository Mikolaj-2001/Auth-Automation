import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';

describe('PersonalID verification', () => {
  const script = readFileSync(resolve('public/personalIdFetch.js'), 'utf8');

  it.each([true, false])('shows the register button only when validity is %s', async (valid) => {
    const reportValidity = jest.fn().mockReturnValue(valid);
    const registerButton = { style: { filter: 'blur(10px)', display: 'none' } };
    const elements: Record<string, unknown> = {
      verifyButton: {},
      PersonalID: { reportValidity },
      registerButton,
    };

    await runInNewContext(`${script}\nfetchLastPersonalID()`, {
      document: { getElementById: (id: string) => elements[id] },
      fetch: jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
      console,
    });

    expect(reportValidity).toHaveBeenCalled();
    if (valid) {
      expect(registerButton.style.display).not.toBe('none');
    } else {
      expect(registerButton.style.display).toBe('none');
    }
  });
});
