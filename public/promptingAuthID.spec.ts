import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as handlebars from 'handlebars';

describe('registration auth ID', () => {
  const template = readFileSync(resolve('src/views/PageView/authIDView.hbs'), 'utf8');
  const loginTemplate = readFileSync(resolve('src/views/PageView/userLogIn.hbs'), 'utf8');
  const script = readFileSync(resolve('public/promptingAuthID.js'), 'utf8');

  function render(templateSource: string, registrationAuthID?: number) {
    const engine = handlebars.create();
    engine.registerPartial('headers', '');
    return engine.compile(templateSource)({ user: {}, registrationAuthID });
  }

  it('displays and prompts with the generated ID after registration', () => {
    const authID = 1234567890123456;
    const html = render(template, authID);
    const match = html.match(/id="registeredAuthID">([^<]+)<\/strong>/);
    expect(match?.[1]).toBe(String(authID));
    const prompt = jest.fn();

    runInNewContext(script, {
      document: { getElementById: () => ({ textContent: match![1] }) },
      prompt,
    });

    expect(prompt).toHaveBeenCalledWith('AuthID for login:', String(authID));
  });

  it('does not prompt on a normal visit to the login page', () => {
    const html = render(loginTemplate);
    expect(html).not.toContain('id="registeredAuthID"');
    const prompt = jest.fn();

    runInNewContext(script, {
      document: { getElementById: () => null },
      prompt,
    });

    expect(prompt).not.toHaveBeenCalled();
  });
});
