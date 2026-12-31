const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('Google login starts directly without a consent checkbox', async () => {
    const app = { innerHTML: '' };
    const elements = {
        navbar: { style: {} }, loginForm: {}, googleLoginSection: { innerHTML: '' },
        googleLoginBtn: {}
    };
    let destination;
    const context = vm.createContext({
        document: { getElementById: id => elements[id] },
        window: { location: { hash: '#/login', assign: url => { destination = url; } } },
        URLSearchParams,
        api: async () => ({ enabled: true }),
        toast: () => {}
    });
    vm.runInContext(fs.readFileSync('src/main/resources/static/js/auth.js', 'utf8'), context);
    context.renderLogin(app);
    await new Promise(resolve => setImmediate(resolve));
    assert.match(elements.googleLoginSection.innerHTML, /Login with Google/);
    assert.doesNotMatch(elements.googleLoginSection.innerHTML, /checkbox/);
    await elements.googleLoginBtn.onclick();
    assert.equal(destination, '/oauth2/authorization/google');
});

test('Google signup displays suggested details, handles duplicate and creates account', async () => {
    const app = { innerHTML: '' };
    const elements = {
        navbar: { style: {} }, googleSignupForm: {}, googleUsername: { value: 'taken' },
        googleEmail: { value: 'user@example.com' }, googleSignupAgree: { checked: false },
        googleSignupError: { textContent: '' }, googleSignupSubmit: {}
    };
    let destination;
    let posts = 0;
    const context = vm.createContext({
        document: { getElementById: id => elements[id] },
        apiResult: async (url, options) => {
            if (!options.method) return { ok: true, data: { username: 'suggested', email: 'user@example.com', token: 'token' } };
            posts++;
            assert.equal(options.body.token, 'token');
            return posts === 1 ? { ok: false, data: { error: 'Username already exists' } } : { ok: true };
        },
        esc: value => String(value).replace(/"/g, '&quot;').replace(/</g, '&lt;'),
        navigate: hash => { destination = hash; }
    });
    vm.runInContext(fs.readFileSync('src/main/resources/static/js/auth.js', 'utf8'), context);
    await context.renderGoogleSignup(app);
    assert.match(app.innerHTML, /value="suggested"/);
    assert.match(app.innerHTML, /value="user@example.com"/);
    assert.match(app.innerHTML, /id="googleSignupAgree"/);
    await elements.googleSignupForm.onsubmit({ preventDefault() {} });
    assert.equal(posts, 0);
    elements.googleSignupAgree.checked = true;
    await elements.googleSignupForm.onsubmit({ preventDefault() {} });
    assert.equal(elements.googleSignupError.textContent, 'Username already exists');
    assert.equal(destination, undefined);
    elements.googleUsername.value = 'new-name';
    await elements.googleSignupForm.onsubmit({ preventDefault() {} });
    assert.equal(destination, '#/dashboard');
});
