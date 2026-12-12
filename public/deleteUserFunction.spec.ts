import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as handlebars from 'handlebars';

describe('account deletion view', () => {
  it('uses the user ID for both delete methods and sends the encoded reference', async () => {
    const userId = '507f1f77bcf86cd799439011';
    const authId = '507f1f77bcf86cd799439012';
    const userRefID = `${authId}@1`;
    const template = readFileSync(resolve('src/views/PageView/userAuthTemplate.hbs'), 'utf8');
    const engine = handlebars.create();
    engine.registerPartial('headers', '');
    const html = engine.compile(template)({
      user: { _id: authId, userId, userRefID, userAuthID: 123 },
    });

    expect(html).toContain(`action="/user/delete/${userId}"`);
    const fields = Object.fromEntries(
      ['userId', 'userRef', 'userAuthID'].map(id => {
        const match = html.match(new RegExp(`id="${id}">([^<]+)</div>`));
        expect(match).not.toBeNull();
        return [id, { textContent: match![1] }];
      }),
    );
    const fetch = jest.fn().mockResolvedValue({ ok: true });
    const assign = jest.fn();
    const context = {
      document: { getElementById: (id: string) => id === 'deleteUserForm' ? {} : fields[id] },
      confirm: () => true,
      alert: jest.fn(),
      fetch,
      window: { location: { assign } },
      console,
    };
    const script = readFileSync(resolve('public/deleteUserFunction.js'), 'utf8');

    await runInNewContext(`${script}\ndeleteUser()`, context);

    expect(fetch).toHaveBeenCalledWith(
      `/auth/user/delete/${encodeURIComponent(userRefID)}`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ userId, userRefID, userAuthID: 123 }),
      }),
    );
    expect(assign).toHaveBeenCalledWith('/user/register');
  });
});
