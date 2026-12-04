import { FIELD_IDS } from './schema.js';

/**
 * Every key under which a developer's test credentials can leave this server: the mapped output
 * key (`credentials` on the asset) and the Airtable field id of that field. Compared in lower case.
 */
export const CREDENTIAL_KEYS: readonly string[] = [
  'credentials',
  FIELD_IDS.assets.credentials,
];

const CREDENTIAL_KEY_SET = new Set(CREDENTIAL_KEYS.map((key) => key.toLowerCase()));

/**
 * Airtable field names can carry an emoji prefix and spaces. After those and zero-width characters
 * are stripped, a key that reads "credential(s)", optionally with a "test" prefix or a "note"
 * suffix, is a credentials key (`testCredentials`, `test_credentials`, `credentialsNote`).
 */
const CREDENTIAL_KEY_NAME = /^(test[ _-]?)?credentials?([ _-]?note)?$/i;
// Characters that show nothing and split a label: format characters (soft hyphen, zero-width and direction marks, invisible
// operators), the combining grapheme joiner, filler letters and variation selectors.
const INVISIBLE = /[\p{Cf}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u3164\uFE00-\uFE0F\uFFA0]/gu;
const KEY_DECORATION = /[\p{Extended_Pictographic}\p{Cf}\u034F\uFE00-\uFE0F]/gu;

function isCredentialKey(key: string): boolean {
  return CREDENTIAL_KEY_SET.has(key.toLowerCase()) || CREDENTIAL_KEY_NAME.test(key.replace(KEY_DECORATION, '').trim());
}

/** A key that is itself a secret label: a string under it is a secret, as in `{ "password": "..." }`. */
const SECRET_KEY_NAME = /^(password|passwd|pwd|passcode|passwort|pw|pin|secret|client[ _-]?secret|secret[ _-]?key|api[ _-]?key|apikey|(?:access|refresh)[ _-]?token|token|otp|2fa[ _-]?code|private[ _-]?key|test[ _-]?login|authorization|cookie|cookies|set[ _-]?cookie|pass[ _-]?code|session|jwt|creds|cred|auth|auth[ _-]?code|totp|bearer|licen[sc]e[ _-]?key|invite[ _-]?code|activation[ _-]?code|access[ _-]?key|magic[ _-]?link|recovery(?:[ _-]?(?:code|key|phrase)s?)?|seed[ _-]?phrase|mnemonic)$/i;
/** The bare key `key` is a word too: its string is masked only when it has the shape of a token (16 or more characters, a letter and a digit, no spaces). */
const BARE_KEY_NAME = /^key$/i;
const TOKEN_SHAPE = /^(?=[^\s]*\d)(?=[^\s]*[A-Za-z])[A-Za-z0-9_\-.~+/=]{16,}$/;
/** A pair such as `{"name":"password","value":"..."}`: one of these keys names the label, `value` holds the secret. */
const PAIR_LABEL_KEYS = ['name', 'key', 'label', 'field'];
/**
 * `pass` alone is a word too ("pass: yes"): an object or an array under it is masked whole, and a string
 * under it is masked unless it reads as a flag or a result.
 */
const CONTAINER_KEY_NAME = /^pass$/i;
const PASS_FLAG = /^(?:yes|no|y|n|true|false|ok|none|n\/a|-|pass(?:ed)?|fail(?:ed)?|skip(?:ped)?)$/i;
const LOGIN_KEY_NAME = /^login$/i;
/**
 * A key whose name, lower-cased with separators removed, holds one of these words is a secret key:
 * `testPassword`, `adminPassword`, `passphrase`, `apiToken`, `x-api-key`. Keys that end in a word that
 * describes a secret and is not one (`tokenType`, `tokenEndpoint`, `passwordPolicy`, `secretRequired`) stay.
 */
const SECRET_KEY_WORD = /(?:password|passwd|passphrase|passcode|secret|token|apikey|privatekey|credential|kennwort|passwort|motdepasse|contrasena|contraseña|wachtwoord|salasana|katasandi)/;
const SECRET_KEY_DESCRIPTOR = /(?:type|endpoint|url|uri|expiry|expires|expiresat|expiresin|count|limit|policy|required|protected|configured|present|ttl|length)$/;
const isSecretKeyBySubstring = (name: string) => {
  const flat = name.toLowerCase().replace(/[\s_.-]/g, '');
  return SECRET_KEY_WORD.test(flat) && !SECRET_KEY_DESCRIPTOR.test(flat);
};
const ENV_SECRET_WORD = /(SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)/;
/** An environment-style name such as `STRIPE_SECRET_KEY`. Two linear tests, not one pattern with two open runs. */
const isEnvSecretName = (name: string) => /^[A-Z0-9_]+$/.test(name) && ENV_SECRET_WORD.test(name);
/**
 * A key that holds one of these as a whole word is a secret key: `demo_pass`, `userPass`, `pwd_txt`, `psw`, `heslo`.
 * A whole word, not a part of one: `hasLocation` and `compass` stay. A key that ends in a word for a result or a
 * setting (`passRate`, `pass_fail`, `pinCount`) stays, and so does a value that reads as a flag ("yes", "passed").
 */
const SECRET_KEY_PARTS = new Set([
  'pass', 'pwd', 'psw', 'pswd', 'pw', 'passw', 'pword', 'mdp', 'pin', 'otp', 'senha', 'heslo', 'haslo', 'hasło', 'jelszo', 'jelszó', 'lozinka',
  'kodeord', 'adgangskode', 'losenord', 'lösenord', 'passord', 'sifre', 'şifre', 'parola', 'clave', 'geslo', 'zaporka',
]);
const RESULT_KEY_TAIL = new Set([
  'rate', 'fail', 'failed', 'status', 'result', 'results', 'count', 'total', 'percent', 'score', 'mark', 'through', 'flag', 'type', 'policy', 'required',
  'enabled', 'url', 'length',
]);
function isSecretKeyByWord(name: string): boolean {
  const words = identWords(name);
  return !RESULT_KEY_TAIL.has(words[words.length - 1] ?? '') && words.some((word) => SECRET_KEY_PARTS.has(word));
}
/**
 * A key about the way in (`access`, `loginInfo`, `zugang`) often holds a user and a secret in one string. Under it a word of
 * 8 or more characters that holds a letter and a digit goes. A key that ends in a word for a plain fact (`accessMode`, `loginUrl`) stays.
 * The word `account` is not in the list: `approved_by_account` holds an id that a bot must read.
 */
const ACCESS_KEY_WORDS = new Set(['login', 'logon', 'signin', 'access', 'zugang', 'acceso', 'creds']);
const PLAIN_KEY_TAIL = new Set([
  'id', 'ids', 'name', 'email', 'type', 'status', 'url', 'uri', 'level', 'plan', 'tier', 'date', 'at', 'count', 'mode', 'role', 'scope', 'scopes', 'method',
  'policy', 'required', 'enabled', 'link', 'page', 'path', 'host', 'domain', 'provider',
]);
function isAccessKey(name: string): boolean {
  const words = identWords(name);
  return !PLAIN_KEY_TAIL.has(words[words.length - 1] ?? '') && words.some((word) => ACCESS_KEY_WORDS.has(word));
}
const LOOSE_TOKEN = /(?<![^\s"'(\[{<=:,;|])(?!\[masked)(?!\S{0,200}@)(?!https?:)(?=[^\s"')\]}>,;|]{0,200}\d)(?=[^\s"')\]}>,;|]{0,200}[A-Za-z])[^\s"')\]}>,;|]{8,200}/g;
const maskLooseTokens = (text: string) => text.replace(LOOSE_TOKEN, MASK);
function isSecretLabel(label: string): boolean {
  const name = label.replace(KEY_DECORATION, '').trim();
  return SECRET_KEY_NAME.test(name) || CONTAINER_KEY_NAME.test(name) || isEnvSecretName(name) || isSecretKeyBySubstring(name) || isSecretKeyByWord(name);
}

export const MASKED_VALUE = '[masked: a value is present]';

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * A pattern mask for free text: it keeps the label and hides the value after it. It is a pattern
 * mask and it cannot find every credential in free text: a password with no label, a label this
 * list lacks, a secret split over lines or words, or one written in prose passes. Prose such as
 * "tokens in URLs" has no separator and never matches. For the second group of
 * labels the value must be 6 or more characters from the set below, so "token: see section 3"
 * stays; "token: refreshing" is masked. We kept the rule simple and chose to over-mask.
 * Every pattern is linear: a label match is followed by one separator and one value, a repeated
 * group holds only alternatives that start with different characters, and every open-ended run
 * is bounded or ends the match, so a long string of adversarial text costs a few passes.
 * Zero-width characters are stripped before matching, and the original text returns when nothing matched.
 */
const LABEL_START = '(?<![A-Za-z0-9])';
// Markdown and HTML around a label or a value: **bold**, __bold__, `code`, <b>, </strong>.
const TAG = '<\\/?(?:b|i|u|em|strong|code|pre|tt|kbd|span|p|br|div|mark|small|font|td|th|li)\\s?\\/?>';
const MARK = `(?:[*_\`]|${TAG})`;
const SEPARATOR = `((?:${MARK}|["']|\\s)*[:=：](?:${MARK}|\\s)*)`;
// After "is" or "was", a plain English word that describes a password is not a value: "no password is stored".
// "password is given: X" is not read here: the lead-word rule below masks the value and keeps the words.
const PLAIN_AFTER_IS = '(?!(?:stored|saved|kept|shown|visible|hidden|shared|used|checked|logged|exposed|sent|known|given|entered|provided|supplied|as|below|here|follows|not|never|always|only|also|hashed|encrypted|rotated|required|must|should|optional|mandatory)\\b)';
// "password is X", "password was X", "password - X" (also with a long dash) and "password -> X" only for the labels that are rarely prose on their own.
const WORD_SEPARATOR = `((?:${MARK}|["']|\\s)*[:=：](?:${MARK}|\\s)*|\\s+(?:is|was)\\s+${PLAIN_AFTER_IS}|\\s+[-–—]\\s+|[ \\t]*(?:->|=>|[→➜➔➝➞⇒»›])[ \\t]*|[ \\t]+(?:\\.{2,}|…)[ \\t]+)`;
// A value that is already masked stays as it is, so masking twice does not break JSON.
// The value never starts with a character the gap before it could take, so a shorter gap finds no other value.
const VALUE = `(?![*_\`]|${TAG})(?!["']?\\[masked)("[^"]*"|'[^']*'|\\S+)`;
// "user / X" and "user | X" after a label: both parts go.
const PAIR_TAIL = '(?:\\s+/\\s+\\S+|[ \\t]+\\|[ \\t]+[^\\s|]+)?';
// A password can be several words. When the rest of the line is short (60 characters or less, not counting closing
// quotes or brackets and the end of the line), it all goes. A longer line keeps everything after the first word.
// The extension is bounded and lazy, so each label costs at most 60 steps.
const LINE_REST = `(?:[ \\t]+[^\\r\\n]{0,60}?(?=["')\\]}>,;]*[ \\t]*(?:\\r?\\n|$)))?`;
const PASSWORD_LABELS = 'passwords?|passwort|passwd|pwd|passcode|passphrase|access[ _-]?code|pass phrase|pass code|passkey|security answer|recovery[ _-]?codes?|backup[ _-]?codes?|p/w|pswd?|passw|pword|passwrd|pass[ _-]word|p[a@4][s$5]{2}w[o0]rds?';
const PASSWORD_TEXT = new RegExp(`${LABEL_START}(${PASSWORD_LABELS})${WORD_SEPARATOR}${VALUE}${PAIR_TAIL}${LINE_REST}`, 'gi');
// "Password (admin): X", "Password (test account) - X"
const PASSWORD_PAREN_TEXT = new RegExp(`${LABEL_START}((?:${PASSWORD_LABELS})\\s*\\([^)\\n]{1,40}\\))${WORD_SEPARATOR}${VALUE}${PAIR_TAIL}${LINE_REST}`, 'gi');
// The value first: "X is the password", "X (password)". X is one word of 6 to 80 characters that holds a digit or a symbol, so "This is the password" stays.
const VALUE_FIRST_TEXT = new RegExp(
  `(?<![^\\s"'(\`*_>])(?!\\[masked)(?=[^\\s"'()\`*<>]{0,80}[\\d!@#$%^&+=?~])([^\\s"'()\`*<>]{6,80})` +
    `(["'\`*_]{0,4}(?:[ \\t]+(?:is|was)[ \\t]+(?:(?:the|my|our|your|a|its)[ \\t]+)?(?:(?:test|demo|admin|account|user|login|temporary|temp|default|sandbox)[ \\t]+){0,2}(?:${PASSWORD_LABELS}|pass|pw)(?![A-Za-z0-9_])` +
    `|[ \\t]*\\((?:the[ \\t]+)?(?:${PASSWORD_LABELS}|pass|pw)\\)))`,
  'gi',
);
// The same word in other languages: "Mot de passe: X", "Contraseña de prueba: X", "senha de teste: X", "パスワード：X".
// A colon or equals sign only. Up to three words may stand between the label and the separator; a word holds no separator.
const FOREIGN_PASSWORD_LABELS = 'mot[ _-]de[ _-]passe|motdepasse|contrase[nñ]a|contrasena|senha|kennwort|wachtwoord|passord|l[oö]senord|parola|пароль|has[lł]o|[sş]ifre|clave|パスワード|密码|密碼|비밀번호|heslo|jelsz[oó]|salasana|mdp|adgangskode|kodeord|lozinka|zaporka|geslo|kata[ _-]sandi|kata[ _-]laluan|m[aậ]t[ _-]kh[aẩ]u|contrasenya|palavra[ -]passe|pasahitza|slapta[zž]odis|парола|лозинка|гасло|κωδικ[οό]ς|كلمة[ _]المرور|كلمة[ _]السر|סיסמה|סיסמא|รหัสผ่าน|पासवर्ड|暗証番号|口令|암호';
const FOREIGN_LABEL_WORDS = '(?:[ \\t]+[^\\s:=：|]{1,30}){0,3}';
const FOREIGN_PASSWORD_TEXT = new RegExp(`${LABEL_START}((?:${FOREIGN_PASSWORD_LABELS})${FOREIGN_LABEL_WORDS})${SEPARATOR}${VALUE}${PAIR_TAIL}${LINE_REST}`, 'gi');
// `credentials: 'same-origin'` is a fetch option in the console scripts this server makes, not a secret.
const FETCH_CREDENTIALS_MODE = `(?!["'](?:same-origin|include|omit)["'])`;
const SHORT_PASSWORD_TEXT = new RegExp(`${LABEL_START}(pass|pin|pw|credentials|creds|cred)${SEPARATOR}${FETCH_CREDENTIALS_MODE}${VALUE}${PAIR_TAIL}`, 'gi');
const SECRET_LABELS =
  'api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|secret|access[ _-]?token|access[ _-]?key|token|otp|2fa[ _-]?code|licen[sc]e[ _-]?key|invite[ _-]?code|activation[ _-]?code|auth[ _-]?code';
const SECRET_TEXT = new RegExp(
  `${LABEL_START}(${SECRET_LABELS})${SEPARATOR}(?!\\[masked)[A-Za-z0-9_\\-.~+/=]{6,}`,
  'gi',
);
// "API key for testing: X", "password hint: X", "token (staging) = X": one to three plain words, or a note in brackets, between the label and the separator.
const LABEL_WORDS = `(?:[ \\t]+[A-Za-z']{1,20}){1,3}`;
const SECRET_WORDS_TEXT = new RegExp(`${LABEL_START}((?:${SECRET_LABELS})${LABEL_WORDS})([ \\t]*[:=：][ \\t]*)(?!\\[masked)(?=\\S{0,80}[\\d!@#$%^&*+=?~])\\S{6,}`, 'gi');
const PASSWORD_WORDS_TEXT = new RegExp(`${LABEL_START}((?:${PASSWORD_LABELS}|pw)${LABEL_WORDS})([ \\t]*[:=：][ \\t]*)${VALUE}${PAIR_TAIL}${LINE_REST}`, 'gi');
// "Reviewer password (temp) X": a note in brackets and no separator. X holds a digit or a symbol.
const PASSWORD_PAREN_SPACE_TEXT = new RegExp(`${LABEL_START}((?:${PASSWORD_LABELS}|pw)[ \\t]*\\([^)\\n]{1,40}\\))([ \\t]+)(?!\\[masked)(?=\\S{0,80}[\\d!@#$%^&*+=?~])(\\S{6,})`, 'gi');
// "PIN code: X", and the one-time code and seed labels: a colon or equals sign is required, so "enter the PIN" and "the OTP flow" stay. The value has 4 or more characters.
const CODE_LABELS = 'pin[ _-]?code|totp[ _-]?(?:secret|seed)|2fa[ _-]?(?:secret|seed|code)|mfa[ _-]?code|otp|backup[ _-]?code';
const CODE_TEXT = new RegExp(`${LABEL_START}(${CODE_LABELS})${SEPARATOR}(?=\\S{4})${VALUE}`, 'gi');
// "Credentials: user@host, X": the user and the secret are split by a comma. The user holds an at sign, so "credentials: see below, thanks" stays.
const CREDENTIALS_COMMA_TEXT = new RegExp(`${LABEL_START}(credentials?|creds)${SEPARATOR}[^\\s,@]{1,100}@[^\\s,]{1,100},[ \\t]+(?!\\[masked)[^\\s,]+`, 'gi');
// "login: user / secret" and "login: user:secret": the user name stays, the part after the separator goes.
const LOGIN_TEXT = new RegExp(`${LABEL_START}(login)${SEPARATOR}([^\\s/:]+\\s*(?:/|:(?!//))\\s*)(?!\\[masked)\\S+`, 'gi');
// "password for demo is X", "password for the test account: X": up to 5 words after "for".
const PASSWORD_FOR_TEXT = new RegExp(
  `${LABEL_START}(${PASSWORD_LABELS}|pw|pass)(\\s+for(?:\\s+[A-Za-z0-9_.'@+-]{1,60}){1,5}(?:\\s*[:=：]\\s*|\\s+(?:is|was)\\s+${PLAIN_AFTER_IS}))${VALUE}${PAIR_TAIL}${LINE_REST}`,
  'gi',
);
// "password<TAB>X": a tab separates a label and its value, as in a row copied from a sheet. One word goes.
const PASSWORD_TAB_TEXT = new RegExp(`${LABEL_START}(${PASSWORD_LABELS}|pw|pin)( *\\t[ \\t]*)${VALUE}`, 'gi');
// "pass is X", and "pw X", "password X", "Passcode 482913" only for a token of 6 or more characters that holds a digit
// or a symbol. A token that opens a bracket ("Password (admin): X") is left to the patterns above.
const PASS_IS_TEXT = new RegExp(`${LABEL_START}(pass)(\\s+is\\s+)${PLAIN_AFTER_IS}(?!\\[masked)(\\S{4,})`, 'gi');
const PASSWORD_SPACE_TEXT = new RegExp(`${LABEL_START}(${PASSWORD_LABELS}|pw)( +)${PLAIN_AFTER_IS}(?![(\\[])(?=\\S*[^\\sA-Za-z])(\\S{6,})`, 'gi');
// "password | X" where X ends the line. A line under it that is a table rule makes it a table header, which maskTables reads.
const PASSWORD_PIPE_TEXT = new RegExp(
  `${LABEL_START}(${PASSWORD_LABELS})([ \\t]+\\|[ \\t]+)(?!\\[masked)([^\\s|]+)(?=[ \\t]*(?:\\r?\\n|$))(?![ \\t]*\\r?\\n[ \\t]*\\|?[ \\t]*:?-)`,
  'gi',
);
// curl -u user:X and --user user:X: the user name stays.
const CURL_USER_TEXT = /(?<![A-Za-z0-9-])((?:-u|--user)(?:[ \t]+|=)["']?[^\s:"']{1,100}:)(?!\[masked)[^\s"']{1,200}/g;
// Cookie: X and Set-Cookie: X header lines: the value goes to the end of the line or the closing quote.
const COOKIE_TEXT = new RegExp(`(?<![A-Za-z0-9-])((?:Set-)?Cookie${SEPARATOR})(?!["']?\\[masked)("[^"\\r\\n]*"|'[^'\\r\\n]*'|[^\\r\\n"']+)`, 'gi');
// "client secret X": a label and a token of 8 or more characters that holds a digit, with no separator.
const SECRET_SPACE_TEXT = new RegExp(`${LABEL_START}(client[ _-]?secret|secret[ _-]?key|api[ _-]?key|access[ _-]?token)( )(?!\\[masked)(?=[A-Za-z0-9_\\-.~+/=]*\\d)([A-Za-z0-9_\\-.~+/=]{8,})`, 'gi');
// "token X", "secret X", "api key X": a token of 16 or more characters that holds a digit, with no separator.
const TOKEN_SPACE_TEXT = new RegExp(`${LABEL_START}(token|secret|api[ _-]?key)( )(?!\\[masked)(?=[A-Za-z0-9_\\-.~+/=]*\\d)([A-Za-z0-9_\\-.~+/=]{16,})`, 'gi');
// <input type="password" value="X">, in either order of the attributes: the value goes.
const INPUT_TAG_TEXT = /<input\b[^<>]{0,1000}>/gi;
const INPUT_TYPE_PASSWORD = /\stype\s*=\s*["']?password(?![\w-])/i;
const INPUT_VALUE = /(\svalue\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/i;
const maskInputTag = (tag: string) =>
  INPUT_TYPE_PASSWORD.test(tag) ? tag.replace(INPUT_VALUE, (match, head: string, value: string) => (value.includes('[masked') ? match : `${head}"${MASK}"`)) : tag;
// A label that ends an identifier: adminPassword: X, test_password=X, userPass: X, apiToken: X, _authToken=X. The
// identifier is read as one bounded run and judged by a second test in the masker, so a word such as "bypass" or "Note" stays.
const IDENT_SEPARATOR_TEXT = new RegExp(`(?<![A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_]{1,60})${SEPARATOR}`, 'g');
const IDENT_VALUE = new RegExp(VALUE, 'y');
const IDENT_TOKEN_VALUE = /(?![*_`]|["']?\[masked)(?:"[A-Za-z0-9_\-.~+/=]{6,}"|'[A-Za-z0-9_\-.~+/=]{6,}'|[A-Za-z0-9_\-.~+/=]{6,})/y;
const PASSWORD_WORDS = new Set(['password', 'passwd', 'pwd', 'pass', 'passcode', 'passkey', 'passphrase', 'pin']);
const TOKEN_WORDS = new Set(['secret', 'token', 'otp', 'apikey']);
const KEY_PREFIX_WORDS = new Set(['api', 'secret', 'private', 'access', 'client', 'account']);
/** Splits camel case and snake case: `adminPassword` and `admin_password` both read as ["admin", "password"]. */
const identWords = (ident: string) => ident.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_-]+/).filter(Boolean);
function identLabelKind(ident: string): 'password' | 'token' | null {
  const words = identWords(ident);
  const last = words[words.length - 1] ?? '';
  if (PASSWORD_WORDS.has(last)) return 'password';
  if (TOKEN_WORDS.has(last)) return 'token';
  if (last === 'key' && KEY_PREFIX_WORDS.has(words[words.length - 2] ?? '')) return 'token';
  return null;
}
function maskIdentifierLabels(text: string): string {
  let out = '';
  let cursor = 0;
  for (const found of text.matchAll(IDENT_SEPARATOR_TEXT)) {
    const start = found.index! + found[0].length;
    if (found.index! < cursor) continue;
    const kind = identLabelKind(found[1]!);
    if (!kind) continue;
    const pattern = kind === 'password' ? IDENT_VALUE : IDENT_TOKEN_VALUE;
    pattern.lastIndex = start;
    const value = pattern.exec(text);
    if (!value) continue;
    out += `${text.slice(cursor, start)}${MASK}`;
    cursor = start + value[0].length;
  }
  return cursor === 0 ? text : out + text.slice(cursor);
}
// Query strings: ?auth=X, &token=X, &api_key=X (a value of 8 or more characters).
// A percent-coded or entity-coded separator counts: %26token%3DX, &amp;token=X, and a fragment: #token=X.
const QUERY_LEAD = '(?:[?&#]|&amp;|%26|%3F)';
const QUERY_TEXT = new RegExp(
  `(${QUERY_LEAD}(?:auth|token|key|secret|password|passwd|passw|pass|pwd|pw|pswd?|passphrase|passcode|access|access[_-]?key|access_token|refresh_token|id_token|auth[_-]?token|session[_-]?token|private[_-]?key|api_key|apikey|api-key|client_secret|otp|creds|credentials?)(?:=|%3D))(?!\\[masked)[^\\s&#"'<>]{8,}`,
  'gi',
);
// Signed-URL keys: a value of 16 or more characters, so `?sig=ok` stays.
const SIGNED_QUERY_TEXT = /([?&](?:sig|signature|x-amz-signature|x-goog-signature)=)(?!\[masked)[^\s&#"'<>]{16,}/gi;
// A Slack incoming webhook address carries its secret in the path.
const SLACK_WEBHOOK_TEXT = /(?:https?:\/\/)?hooks\.slack\.com\/services\/[A-Za-z0-9\/_-]{8,}/g;
// STRIPE_SECRET_KEY=X, API_TOKEN: X. The name is read as one run and judged by a second test in the replacer.
const ENV_TEXT = new RegExp(`(?<![A-Za-z0-9_])([A-Z0-9_]{4,})${SEPARATOR}${VALUE}`, 'g');
// https://user:X@host, and redis://:X@host with an empty user
const URL_USERINFO_TEXT = /(\b[A-Za-z][A-Za-z0-9+.-]{1,15}:\/\/[^\s:@/]{0,100}:)(?!\[masked)[^\s@/]{1,200}(?=@)/g;
// Authorization: Bearer X, Authorization: Basic X. The scheme stays. A scheme followed by a mask is left alone.
const AUTHORIZATION_TEXT = new RegExp(
  `${LABEL_START}(Authorization${SEPARATOR}(?:(?:Basic|Bearer|Digest|Token)\\s+)?)(?!\\[masked)(?!(?:Basic|Bearer|Digest|Token)\\s+["']?\\[masked)\\S+`,
  'gi',
);
const BEARER_TEXT = /(?<![A-Za-z0-9])(Bearer\s+)(?!\[masked)[A-Za-z0-9._~+/=-]{16,}/gi;
// Values with no label: a JSON Web Token, and tokens that begin with a known prefix.
const JWT_TEXT = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const PREFIX_TOKEN_TEXT =
  /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{8,}|pypi-[A-Za-z0-9_-]{50,}|dckr_pat_[A-Za-z0-9_-]{20,}|ASIA[A-Z0-9]{16}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[bpar]-[A-Za-z0-9-]{10,}|whsec_[A-Za-z0-9]{8,}|shp(?:at|ca|pa|ss)_[A-Za-z0-9]{8,}|AKIA[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35}|ya29\.[A-Za-z0-9_-]{20,}|SG\.[A-Za-z0-9_.-]{20,}|npm_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9_-]{20,}|dop_v1_[A-Za-z0-9_-]{20,}|pat[A-Za-z0-9]{14}\.[0-9a-f]{64}|secret_[A-Za-z0-9]{40,}|ntn_[A-Za-z0-9]{40,}|lin_api_[A-Za-z0-9]{30,}|SK[0-9a-f]{32}|key-[0-9a-f]{32}|figd_[A-Za-z0-9_-]{40,}|ATATT[A-Za-z0-9_-]{50,}|glrt-[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,})/g;
// A private key block: from the BEGIN line to the matching END line, whatever is between them (<br>, quote marks, header lines, dashes, `\n`).
// With no END line the block runs to the end of the text. Each search runs forward once, so the cost is linear.
const PRIVATE_KEY_BEGIN = /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/g;
const PRIVATE_KEY_END = /-----END [A-Z ]{0,30}PRIVATE KEY-----/g;
function maskPrivateKeys(text: string): string {
  let out = '';
  let cursor = 0;
  PRIVATE_KEY_BEGIN.lastIndex = 0;
  for (let begin = PRIVATE_KEY_BEGIN.exec(text); begin; begin = PRIVATE_KEY_BEGIN.exec(text)) {
    PRIVATE_KEY_END.lastIndex = begin.index + begin[0].length;
    const end = PRIVATE_KEY_END.exec(text);
    out += text.slice(cursor, begin.index) + MASK;
    cursor = end ? end.index + end[0].length : text.length;
    PRIVATE_KEY_BEGIN.lastIndex = cursor;
  }
  return cursor === 0 ? text : out + text.slice(cursor);
}
// | Password | X |  (a table row; the value is the cell after the label cell)
const TABLE_LABEL = `(?:${PASSWORD_LABELS}|${FOREIGN_PASSWORD_LABELS}|pass|pw|pin|otp|secret|token|api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|access[ _-]?token|credentials?|creds)`;
const TABLE_TEXT = new RegExp(`(\\|(?:[ \\t]|${MARK})*${TABLE_LABEL}(?:[ \\t]|${MARK})*\\|(?:[ \\t]|${MARK})*)(?!\\[masked)([^|\\n \\t][^|\\n]{0,500})`, 'gi');

// A label in one HTML cell or block and the value in the next: <td>Password</td><td>X</td>, <dt>Password</dt><dd>X</dd>, <p>Password</p><p>X</p>,
// <b>Password</b><br>X. A block tag must stand between them, so "<b>Password</b> is required" stays. The bare word "pass" is not a label here.
const ANY_TAG = '<\\/?[A-Za-z][A-Za-z0-9]{0,15}(?:\\s[^<>]{0,200})?\\/?>';
const BLOCK_TAG = '<\\/?(?:td|th|tr|dt|dd|li|p|br|div|h[1-6]|label)(?:\\s[^<>]{0,200})?\\/?>';
const HTML_LABEL = `(?:${PASSWORD_LABELS}|${FOREIGN_PASSWORD_LABELS}|pw|pin|otp|secret|token|api[ _-]?key|apikey|client[ _-]?secret|secret[ _-]?key|access[ _-]?token|credentials?|creds)`;
const HTML_CELL_TEXT = new RegExp(
  `${LABEL_START}(${HTML_LABEL})((?:[ \\t]|[*_\`:：])*(?:${ANY_TAG}\\s*){0,4}${BLOCK_TAG}\\s*(?:${ANY_TAG}\\s*){0,4})(?!\\[masked)([^<\\s][^<\\r\\n]{0,200})`,
  'gi',
);
// An HTML table with a header row: a label cell in the header hides the cell in the same column of each row under it.
// The scan of a row stops at the next row, and the scan of a cell at the next cell, so many opening tags with no closing tag cost one pass.
const HTML_ROW = /<tr\b[^<>]{0,200}>(?:(?!<tr\b)[\s\S]){0,4000}?<\/tr>/gi;
const HTML_CELL = /(<t[hd]\b[^<>]{0,200}>)((?:(?!<t[hd]\b)[\s\S]){0,1000}?)(<\/t[hd]>)/gi;
const HTML_TAGS = new RegExp(ANY_TAG, 'g');
const HTML_CELL_LABEL = new RegExp(`^(?:\\s|[*_\`:：])*${HTML_LABEL}(?:\\s|[*_\`:：])*$`, 'i');
function maskHtmlTables(text: string): string {
  if (!text.includes('<tr') && !text.includes('<TR')) return text;
  let columns: number[] = [];
  let width = 0;
  return text.replace(HTML_ROW, (row: string) => {
    const cells = [...row.matchAll(HTML_CELL)];
    // A header: a label in a <th> with no <td> after it, or a label in a <td>.
    const labels = cells.flatMap((cell, index) => {
      if (!HTML_CELL_LABEL.test(cell[2]!.replace(HTML_TAGS, ' '))) return [];
      const next = cells[index + 1];
      return /^<th/i.test(cell[1]!) && next && /^<td/i.test(next[1]!) ? [] : [index];
    });
    if (labels.length > 0) {
      columns = labels;
      width = cells.length;
      return row;
    }
    if (columns.length === 0 || cells.length !== width) {
      columns = [];
      return row;
    }
    let index = -1;
    return row.replace(HTML_CELL, (cell: string, open: string, inner: string, close: string) => {
      index += 1;
      return !columns.includes(index) || inner.trim() === '' || inner.includes(MASK) ? cell : `${open}${MASK}${close}`;
    });
  });
}

const TABLE_CELL_LABEL = new RegExp(`^(?:[ \\t]|${MARK})*${TABLE_LABEL}(?:[ \\t]|${MARK})*$`, 'i');
const TABLE_RULE = /^[ \t|:+-]+$/;
const MAX_TABLE_LINE = 2000;

/**
 * A horizontal table: a header row with a cell that holds a label (`| User | Password |`) hides the cell in the same
 * column of the next row (after an optional `|---|---|` rule). A row that already holds a mask is a vertical row and is not a header.
 * One pass over the lines; a line longer than MAX_TABLE_LINE is skipped.
 */
function maskTables(text: string): string {
  if (!text.includes('|') || !text.includes('\n')) return text;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length - 1; i += 1) {
    const head = lines[i]!;
    if (head.length > MAX_TABLE_LINE || !head.includes('|') || head.includes(MASK)) continue;
    const cells = head.split('|');
    const columns = cells.flatMap((cell, index) => (TABLE_CELL_LABEL.test(cell) ? [index] : []));
    if (columns.length === 0) continue;
    let next = i + 1;
    const rule = lines[next]!.replace(/\r$/, '');
    if (rule.length <= MAX_TABLE_LINE && rule.includes('-') && TABLE_RULE.test(rule)) next += 1;
    const row = lines[next];
    if (row === undefined || row.length > MAX_TABLE_LINE || !row.includes('|')) continue;
    const values = row.split('|');
    for (const column of columns) {
      const value = values[column];
      if (value === undefined || value.trim() === '' || value.includes(MASK)) continue;
      const lead = value.length - value.trimStart().length;
      const trail = value.length - value.trimEnd().length;
      values[column] = `${value.slice(0, lead)}${MASK}${value.slice(value.length - trail)}`;
    }
    lines[next] = values.join('|');
  }
  return lines.join('\n');
}

const MASK = '[masked]';
const LINE_LABEL = /^[ \t*_`#>|-]*(?:password|passwort|passwd|pwd|passcode|pw|pin|secret|token|api[ _-]?key)[ \t*_`:]*$/i;
const LINE_TOKEN = /^([ \t]*)(\S{1,200})([ \t]*)$/;
const LINE_INTRO = /\b(?:login|credentials?|account|test user)\b/i;
const LINE_PAIR = /^([ \t]*(?:[-*•][ \t]+)?[^\s/:]{1,60}[ \t]*(?:\/|:(?!\/\/))[ \t]*)(\S{1,200})([ \t]*)$/;
const MAX_LINE = 300;

/**
 * Two shapes that need the line before: a label alone on its line with the value alone on the next,
 * and a `user / X` or `user:X` line after a line that says login, credentials, account or test user.
 * One pass over the lines, and a line longer than MAX_LINE is skipped.
 */
function maskLines(text: string): string {
  if (!text.includes('\n')) return text;
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i += 1) {
    const prev = lines[i - 1]!.replace(/\r$/, '');
    const line = lines[i]!.replace(/\r$/, '');
    if (prev.length > MAX_LINE || line.length > MAX_LINE || line.includes(MASK)) continue;
    const cr = lines[i]!.endsWith('\r') ? '\r' : '';
    const alone = LINE_LABEL.test(prev) ? LINE_TOKEN.exec(line) : null;
    if (alone) {
      lines[i] = `${alone[1]}${MASK}${alone[3]}${cr}`;
      continue;
    }
    const pair = LINE_INTRO.test(prev) ? LINE_PAIR.exec(line) : null;
    if (pair) lines[i] = `${pair[1]}${MASK}${pair[3]}${cr}`;
  }
  return lines.join('\n');
}

// "(demo@example.test / X)", "(demo@example.test | X)" and "demo@example.test | X": a user with an at sign and the part after it.
// The second form needs white space around the separator, so a URL such as https://demo@host/path stays.
const PAIR_USER = '[^\\s()/@|]{1,64}@[^\\s()/@|]{1,255}';
const PAIR_TEXT = new RegExp(`(\\([ \\t]*${PAIR_USER}[ \\t]*[/|][ \\t]*|(?<![^\\s|:;,])${PAIR_USER}[ \\t]+[/|][ \\t]+)(?!\\[masked)([^\\s()|]{1,200})`, 'g');
// The word must stand alone: "test" in a host name (example.test) or "demo" in demo@ is not an intro.
const PAIR_INTRO = /(?<![.@\w-])(?:credentials?|demo|login|account|test)(?![\w@-])/i;

/**
 * A user and secret pair after a line or a label (on the same line, before the pair) that holds credentials,
 * demo, login, account or test. The pattern runs over the whole text; each match reads at most MAX_LINE
 * characters around it to find its line and the line before, and a line longer than MAX_LINE is skipped.
 */
function pairIntro(text: string, offset: number): boolean {
  const before = text.slice(Math.max(0, offset - MAX_LINE - 1), offset);
  const cut = before.lastIndexOf('\n');
  const after = text.slice(offset, offset + MAX_LINE + 1);
  const end = after.indexOf('\n');
  if ((cut < 0 && offset > MAX_LINE) || (end < 0 ? after.length : end) + before.length - cut - 1 > MAX_LINE) return false;
  const prefix = before.slice(cut + 1);
  if (PAIR_INTRO.test(prefix)) return true;
  if (cut < 0) return false;
  const lineStart = offset - prefix.length;
  const prevText = text.slice(Math.max(0, lineStart - MAX_LINE - 2), lineStart - 1);
  const prevCut = prevText.lastIndexOf('\n');
  if (prevCut < 0 && lineStart - 1 > MAX_LINE) return false;
  return PAIR_INTRO.test(prevText.slice(prevCut + 1));
}
function maskPairs(text: string): string {
  if (!text.includes('@')) return text;
  return text.replace(PAIR_TEXT, (match: string, head: string, _value: string, offset: number) => (pairIntro(text, offset) ? `${head}${MASK}` : match));
}

// An address and a value after it on the same line: "demo@example.test, X", "demo@example.test:X", "demo@example.test - X",
// "demo@example.test and X", "demo@example.test (code X)", "Login demo@example.test X". A value of 6 or more characters that holds a digit
// or a symbol goes. After a comma, a colon, a dash, an arrow or a slash, and with an intro word (login, credentials, account, demo, test)
// on the line or the line before, a plain word of 4 or more characters goes too. An address inside a URL is not read.
const ADDRESS = '[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\\.[A-Za-z0-9-]{1,63}){1,8}';
const ADDRESS_MARK = '(?:[ \\t]*[,;:][ \\t]*|[ \\t]+(?:-{1,2}>?|=>|\\/{1,2}|[|+–—→➜»])[ \\t]+)';
const ADDRESS_WORD = '[ \\t]+(?:and|with|then|plus|&)[ \\t]+';
const ADDRESS_LABEL = `(?:\\(?(?:(?:the|a|its)[ \\t]+)?(?:${PASSWORD_LABELS}|pass|pw|code|pin|secret|token|key)[ \\t]*[:=]?[ \\t]*|\\()?`;
const ADDRESS_VALUE_TEXT = new RegExp(
  `(?<![A-Za-z0-9._%+-]|\\/\\/)(${ADDRESS}\\)?(?:(${ADDRESS_MARK})|${ADDRESS_WORD}|[ \\t]+)${ADDRESS_LABEL})(?!\\[masked)(?!https?:|www\\.)([^\\s()|,;<>"'@]{4,200})(?=[\\s()|,;<>"']|$)`,
  'gi',
);
const TOKEN_LIKE = /^(?=.*[\d!#$%^&*+=?~_]).{6,}$/;
const PLAIN_AFTER_ADDRESS = /^(?:then|and|please|click|sign|select|open|enter|with|the|see|use|uses|password|pass|login|from|into|your|this|that|will|must|should|have|when)$/i;
// With `words`, a joining word (and, with, then, plus) or a space counts as a mark: the first pass, before a label rule can hide the address.
function maskAddressValues(text: string, words = false): string {
  if (!text.includes('@')) return text;
  return text.replace(ADDRESS_VALUE_TEXT, (match: string, head: string, mark: string | undefined, value: string, offset: number) => {
    if (TOKEN_LIKE.test(value)) return `${head}${MASK}`;
    return (mark !== undefined || words) && !PLAIN_AFTER_ADDRESS.test(value.replace(/\.$/, '')) && pairIntro(text, offset) ? `${head}${MASK}` : match;
  });
}

// A sign-in phrase with a plain word as the password. The value has no digit and no symbol, so the words around it are the only sign.
// "Sign in with demo/X", "Log in as rev with X", "sign in code is X", "We reset the password to X".
const SIGN_IN = '(?<![A-Za-z])(?:log|sign)[ -]?(?:in|on)';
const PLAIN_VALUE = `(?!\\[masked)([^\\s()|,;<>"']{4,200})`;
const SIGN_IN_PAIR_TEXT = new RegExp(`(${SIGN_IN}[ \\t]+(?:with|using|as)[ \\t]+[\\w.@+-]{2,64}[ \\t]*[/|:][ \\t]*)${PLAIN_VALUE}`, 'gi');
const SIGN_IN_AS_TEXT = new RegExp(
  `(${SIGN_IN}[ \\t]+as[ \\t]+[\\w.@+-]{2,64}[ \\t]+(?:with|using)[ \\t]+(?:(?:the[ \\t]+)?(?:password|pass|pw|code)[ \\t]+)?)${PLAIN_VALUE}`,
  'gi',
);
const SIGN_IN_CODE_TEXT = new RegExp(`(${SIGN_IN}[ \\t]+(?:code|pin|key)[ \\t]*(?:is[ \\t]|[:=])[ \\t]*)${PLAIN_VALUE}`, 'gi');
const RESET_TO_TEXT = new RegExp(
  `((?<![A-Za-z])(?:set|reset|changed|updated)[ \\t]+(?:(?:the|your|its|a|their|my|our)[ \\t]+)?(?:${PASSWORD_LABELS}|pw|pass)[ \\t]+to[ \\t]+)${PLAIN_VALUE}`,
  'gi',
);
// A heading that is only an intro word, then a line that is only an address, then a line that is only one word.
const HEADING_PAIR_TEXT = new RegExp(
  `(^[ \\t]*(?:test[ \\t]+)?(?:credentials?|login|account|demo)[ \\t]*:?[ \\t]*\\r?\\n(?:[ \\t]*\\r?\\n){0,2}[ \\t]*(?:${ADDRESS}|\\[masked\\])[ \\t]*\\r?\\n(?:[ \\t]*\\r?\\n){0,2}[ \\t]*)(?!\\[masked)(\\S{4,200})(?=[ \\t]*\\r?$)`,
  'gim',
);
const headOnly = (_match: string, head: string) => `${head}${MASK}`;
function maskSignInPhrases(text: string): string {
  return text
    .replace(SIGN_IN_PAIR_TEXT, headOnly)
    .replace(SIGN_IN_AS_TEXT, headOnly)
    .replace(SIGN_IN_CODE_TEXT, headOnly)
    .replace(RESET_TO_TEXT, headOnly)
    .replace(HEADING_PAIR_TEXT, headOnly);
}

// A lead word, a short linking phrase (up to 4 words) and a separator, or a phrase that ends in is/are/was: "password is given: X", "pass given - X",
// "password sent -> X", "the password is as follows: X". The value is the rest of the line, or the next non-empty line when nothing follows the separator.
const LEAD_LINK = 'is|are|was|were|be|been|has|have|now|given|provided|sent|set|to|as|follows|following|below|here|shared|supplied|stored|saved|kept|attached|included|listed|noted|the';
const LEAD_VALUE_TEXT = new RegExp(
  `${LABEL_START}(?:${PASSWORD_LABELS}|pass|pw)(?![A-Za-z0-9_])(?:${MARK})*(?:[ \\t]+(?:${LEAD_LINK})(?![A-Za-z0-9_])){1,4}` +
    `(?:(?:${MARK}|[ \\t])*(?:->|=>|[:=：→–—-])(?:${MARK}|[ \\t])*|(?<=\\b(?:is|are|was|were))[ \\t]+${PLAIN_AFTER_IS})`,
  'gi',
);
// "password has been set to X", "pw was changed to X": X is 6 or more characters with a digit or a symbol.
const SET_TO_TEXT = new RegExp(
  `${LABEL_START}((?:${PASSWORD_LABELS}|pw|pass)(?:[ \\t]+(?:is|was|has|have|been|now|just)){0,3}[ \\t]+(?:set|changed|reset|updated))([ \\t]+to[ \\t]+)(?!\\[masked)(?=\\S{0,80}[\\d!@#$%^&*+=?~])\\S{6,}`,
  'gi',
);
const CLOSERS = new Set(['"', "'", ')', ']', '}', ',', ';', '>', ' ', '\t', '\r']);
function maskLeadValues(text: string): string {
  let out = '';
  let cursor = 0;
  for (const found of text.matchAll(LEAD_VALUE_TEXT)) {
    const start = found.index! + found[0].length;
    if (start < cursor) continue;
    let from = start;
    let eol = text.indexOf('\n', from);
    if (eol < 0) eol = text.length;
    if (text.slice(from, eol).trim() === '') {
      from = -1;
      for (let lineStart = eol + 1; lineStart <= text.length && lineStart > 0; lineStart = eol + 1) {
        eol = text.indexOf('\n', lineStart);
        if (eol < 0) eol = text.length;
        if (text.slice(lineStart, eol).trim() !== '') {
          from = lineStart;
          break;
        }
        if (eol >= text.length) break;
      }
      if (from < 0) continue;
    }
    const line = text.slice(from, eol);
    let stop = line.length;
    while (stop > 0 && CLOSERS.has(line[stop - 1]!)) stop -= 1;
    const value = line.slice(0, stop);
    const lead = value.length - value.trimStart().length;
    if (value.trim() === '' || value.trimStart().startsWith('[masked')) continue;
    out += `${text.slice(cursor, from)}${value.slice(0, lead)}${MASK}`;
    cursor = from + value.length;
  }
  return cursor === 0 ? text : out + text.slice(cursor);
}

// No-break and other Unicode spaces read as a plain space; a Cyrillic or Greek look-alike letter in a word that also holds
// Latin letters reads as the Latin letter. Both are linear: one pass, and a word chunk holds at most 40 letters.
const UNICODE_SPACES = /[\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]/g;
const MIXED_WORD = /\p{L}{2,40}/gu;
const LOOKALIKES: Record<string, string> = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', х: 'x', у: 'y', і: 'i', ѕ: 's', ј: 'j', ԁ: 'd', ԛ: 'q', ԝ: 'w',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I', Ѕ: 'S', Ј: 'J',
  ο: 'o', α: 'a', ε: 'e', ρ: 'p', ν: 'v', ι: 'i', κ: 'k', χ: 'x', υ: 'u', ω: 'w', τ: 't',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
};
const demixWord = (word: string) =>
  /[A-Za-z]/.test(word) && /[\u0370-\u03FF\u0400-\u052F]/.test(word) ? word.replace(/[\u0370-\u03FF\u0400-\u052F]/g, (ch) => LOOKALIKES[ch] ?? ch) : word;
// "Basic X" with no label: base64 text of 8 or more characters that holds a digit or an equals sign. "Basic plan" stays.
const BASIC_TEXT = /(?<![A-Za-z0-9])(Basic[ \t]+)(?!\[masked)(?=[A-Za-z0-9+/]*[0-9=])[A-Za-z0-9+/]{8,}={0,2}/gi;
// ?code=X, &session=X, sid, jwt, bearer: a value of 12 or more characters that holds a letter and a digit. ?code=abc stays.
const SHAPED_QUERY_TEXT = new RegExp(
  `(${QUERY_LEAD}(?:code|session|sid|jwt|bearer|p|k|t|tok|ticket|magic|invite)(?:=|%3D))(?!\\[masked)(?=[^\\s&#"'<>]{12})(?=[^\\s&#"'<>]{0,400}[A-Za-z])(?=[^\\s&#"'<>]{0,400}\\d)[^\\s&#"'<>]+`,
  'gi',
);
// ?p=X, ?s=X, ?k=X, ?ott=X: a value of 8 or more characters that holds a letter and a digit. ?p=2 and ?s=shoes stay.
const SHORT_QUERY_TEXT = new RegExp(
  `(${QUERY_LEAD}(?:p|s|k|ott|pss)(?:=|%3D))(?!\\[masked)(?=[^\\s&#"'<>]{0,80}[A-Za-z])(?=[^\\s&#"'<>]{0,80}\\d)[^\\s&#"'<>]{8,}`,
  'gi',
);
// A secret in a path: /login/X, /reset/X, /invite/X. X is 12 or more characters with a letter and two digits, so /auth/oauth2callback stays.
const PATH_SECRET_TEXT =
  /(\/(?:login|signin|sign-in|auth|token|secret|password|reset|magic|invite|verify|session|access)\/)(?!\[masked)(?=[^\s\/?#"'<>]{0,400}[A-Za-z])(?=[^\s\/?#"'<>]{0,400}\d[^\s\/?#"'<>]{0,400}\d)[^\s\/?#"'<>]{12,}/gi;
// "pass X": the word and a token of 8 or more characters that holds a letter and a digit. "pass the review" and "pass 2024" stay.
const PASS_SPACE_TEXT = new RegExp(`${LABEL_START}(pass)( +)(?!\\[masked)(?=[A-Za-z0-9_\\-.~+/=]*\\d)(?=[A-Za-z0-9_\\-.~+/=]*[A-Za-z])([A-Za-z0-9_\\-.~+/=]{8,})`, 'gi');
// {"name":"password","value":"X"} in text that is not valid JSON as a whole.
const JSON_PAIR_TEXT = /("(?:name|key|label|field)"\s*:\s*"([^"\\]{1,60})"\s*,\s*"value"\s*:\s*)"[^"\\]*"/gi;

// Full-width forms, mathematical letters, circled and squared letters and small raised letters read as the plain character. The full-width
// quote mark and backslash stay (as a plain character they could break JSON text around them), and so does the full-width colon, which the patterns read as it is.
const COMPAT_FORMS = /[\uFF01-\uFF5E\u2460-\u24FF\u2070-\u209F\u{1D400}-\u{1D7FF}\u{1F100}-\u{1F189}]/gu;
const foldCompat = (ch: string) => (ch === '\uFF02' || ch === '\uFF3C' || ch === '\uFF1A' ? ch : ch.normalize('NFKC'));
// HTML character references: &#119; &#x77; &colon; &nbsp;. A reference to a quote mark, a backslash or a control character stays coded:
// decoded, it could break JSON text around it. A name that is not in the list stays.
const ENTITY = /&(?:#(\d{1,7})|#[xX]([0-9A-Fa-f]{1,6})|([A-Za-z]{2,8}));/g;
const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'], ['lt', '<'], ['gt', '>'], ['nbsp', ' '], ['ensp', ' '], ['emsp', ' '], ['thinsp', ' '], ['colon', ':'], ['equals', '='], ['sol', '/'],
  ['commat', '@'], ['period', '.'], ['comma', ','], ['semi', ';'], ['lpar', '('], ['rpar', ')'], ['hyphen', '-'], ['dash', '-'], ['ndash', '\u2013'],
  ['mdash', '\u2014'], ['rarr', '\u2192'], ['vert', '|'], ['verbar', '|'], ['num', '#'], ['quest', '?'], ['excl', '!'], ['percnt', '%'], ['dollar', '$'],
  ['plus', '+'], ['ast', '*'], ['lowbar', '_'], ['apos', "'"], ['shy', '\u00AD'], ['zwnj', '\u200C'], ['zwj', '\u200D'], ['lrm', '\u200E'], ['rlm', '\u200F'],
]);
function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(ENTITY, (match: string, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (name !== undefined) return NAMED_ENTITIES.get(name) ?? NAMED_ENTITIES.get(name.toLowerCase()) ?? match;
    const code = dec !== undefined ? Number(dec) : parseInt(hex!, 16);
    if (code < 0x20 || code > 0x10ffff || code === 0x22 || code === 0x5c || (code >= 0x7f && code <= 0x9f) || (code >= 0xd800 && code <= 0xdfff)) return match;
    return String.fromCodePoint(code);
  });
}
// A label word with an accent that the lists lack ("Pas\u015Bword", "s\u00E9cret"): the word reads without the accent. Any other word keeps its accents.
// A label that the lists hold with its accent ("Contrase\u00F1a", "Jelsz\u00F3") is not in this list, so it keeps the accent.
const ACCENT_WORD = /[\p{L}\p{Mn}]{2,60}/gu;
const COMBINING = /\p{Mn}/gu;
const LABEL_WORD =
  /^(?:passwords?|passwort|passwd|pwd|passcode|passphrase|passkey|pswd?|passw|pword|passwrd|pass|pw|pin|secret|token|credentials?|creds|login|otp|apikey|senha|kennwort|wachtwoord|passord|parola|clave|heslo|salasana|adgangskode|kodeord|lozinka|zaporka|geslo|contrasenya|pasahitza)$/i;
function plainLabelWord(word: string): string {
  if (!/[^\x00-\x7F]/.test(word)) return word;
  const bare = word.normalize('NFD').replace(COMBINING, '');
  return bare !== word && LABEL_WORD.test(bare) ? bare : word;
}

function runMasks(clean: string): string {
  const keepLabel = (_match: string, label: string, separator: string) => `${label}${separator}${MASK}`;
  return maskSignInPhrases(maskAddressValues(maskPairs(maskLines(maskHtmlTables(maskTables(maskIdentifierLabels(
    maskLeadValues(maskPrivateKeys(maskAddressValues(clean, true)))
      .replace(JWT_TEXT, MASK)
      .replace(PREFIX_TOKEN_TEXT, MASK)
      .replace(URL_USERINFO_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(AUTHORIZATION_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(BEARER_TEXT, (_match, label: string) => `${label}${MASK}`)
      .replace(COOKIE_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(CURL_USER_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(CREDENTIALS_COMMA_TEXT, keepLabel)
      .replace(PASSWORD_FOR_TEXT, keepLabel)
      .replace(PASSWORD_PAREN_TEXT, keepLabel)
      .replace(HTML_CELL_TEXT, keepLabel)
      .replace(VALUE_FIRST_TEXT, (_match, _value: string, tail: string) => `${MASK}${tail}`)
      .replace(PASSWORD_TEXT, keepLabel)
      .replace(PASSWORD_WORDS_TEXT, keepLabel)
      .replace(PASSWORD_PAREN_SPACE_TEXT, keepLabel)
      .replace(SET_TO_TEXT, keepLabel)
      .replace(FOREIGN_PASSWORD_TEXT, keepLabel)
      .replace(SHORT_PASSWORD_TEXT, keepLabel)
      .replace(SECRET_TEXT, keepLabel)
      .replace(SECRET_WORDS_TEXT, keepLabel)
      .replace(CODE_TEXT, keepLabel)
      .replace(PASS_IS_TEXT, keepLabel)
      .replace(PASS_SPACE_TEXT, keepLabel)
      .replace(BASIC_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(JSON_PAIR_TEXT, (match: string, head: string, label: string) => (isSecretLabel(label) ? `${head}"${MASK}"` : match))
      .replace(PASSWORD_TAB_TEXT, keepLabel)
      .replace(PASSWORD_SPACE_TEXT, keepLabel)
      .replace(SECRET_SPACE_TEXT, keepLabel)
      .replace(TOKEN_SPACE_TEXT, keepLabel)
      .replace(INPUT_TAG_TEXT, maskInputTag)
      .replace(QUERY_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(SHAPED_QUERY_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(SHORT_QUERY_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(SIGNED_QUERY_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(PATH_SECRET_TEXT, (_match, head: string) => `${head}${MASK}`)
      .replace(SLACK_WEBHOOK_TEXT, MASK)
      .replace(ENV_TEXT, (match: string, name: string, separator: string, value: string) =>
        // Like the label lists above: a short value after a secret-type name stays, "SECRET_KEY: abc12".
        isEnvSecretName(name) && (value.length >= 6 || /PASS(WOR)?D/.test(name)) ? `${name}${separator}${MASK}` : match,
      )
      .replace(TABLE_TEXT, (_match, head: string, cell: string) => `${head}${MASK}${cell.slice(cell.trimEnd().length)}`)
      .replace(PASSWORD_PIPE_TEXT, keepLabel)
      .replace(LOGIN_TEXT, (_match, label: string, separator: string, user: string) => `${label}${separator}${user}${MASK}`),
  )))))));
}

export function maskCredentialText(text: string): string {
  const clean = decodeEntities(text)
    .replace(COMPAT_FORMS, foldCompat)
    .replace(INVISIBLE, '')
    .replace(UNICODE_SPACES, ' ')
    .replace(MIXED_WORD, demixWord)
    .replace(ACCENT_WORD, plainLabelWord);
  const masked = runMasks(clean);
  return masked === clean ? text : masked;
}

/** Deeper than any real answer: the part below is hidden as one value. */
const MAX_DEPTH = 64;

/**
 * A copy of a thrown error with every own string field masked (`message`, `stack`, `body`, ...), its `cause`, and each entry of `errors`
 * (an AggregateError). The prototype and the other own fields (such as `code`) stay. A cycle or a chain deeper than MAX_DEPTH ends in a masked stand-in.
 */
export function maskedError(error: unknown, seen: WeakMap<object, Error> = new WeakMap(), depth = 0): Error {
  if (!(error instanceof Error)) return new Error(maskCredentialText(String(error)));
  const known = seen.get(error);
  if (known) return known;
  if (depth > MAX_DEPTH) return new Error(MASKED_VALUE);
  const copy = Object.create(Object.getPrototypeOf(error)) as Error;
  seen.set(error, copy);
  const maskField = (key: string, field: unknown): unknown => {
    if (field instanceof Error) return maskedError(field, seen, depth + 1);
    return maskCredentials({ [key]: field })[key];
  };
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(error))) {
    let field: unknown;
    try {
      field = 'value' in descriptor ? descriptor.value : Reflect.get(error, key);
    } catch {
      field = MASKED_VALUE;
    }
    const masked = key === 'errors' && Array.isArray(field) ? field.map((entry, index) => maskField(String(index), entry)) : maskField(key, field);
    Object.defineProperty(copy, key, { value: masked, writable: true, enumerable: descriptor.enumerable, configurable: true });
  }
  return copy;
}

export function maskCredentials<T>(value: T): T {
  return walk(value, 0) as T;
}

/** A string that is itself JSON is parsed, masked and written again; any other string gets the text mask. */
function maskString(text: string, depth: number): string {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text);
      const masked = maskCredentialText(JSON.stringify(walk(parsed, depth + 1)));
      // Text that holds nothing to hide keeps its own spacing.
      return masked === JSON.stringify(parsed) ? text : masked;
    } catch {
      // Not JSON, or too deep to walk: the text mask below is the fallback.
    }
  }
  return maskCredentialText(text);
}

/** Every string under a credential key goes, whatever the shape below it; numbers and flags stay. */
function maskAllStrings(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return MASKED_VALUE;
  if (Array.isArray(value)) return value.map((child) => maskAllStrings(child, depth + 1));
  if (typeof value === 'string') return value === '' ? value : MASKED_VALUE;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, maskAllStrings(child, depth + 1)]));
}

function walk(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return MASKED_VALUE;
  if (Array.isArray(value)) return value.map((child) => walk(child, depth + 1));
  if (typeof value === 'string') return maskString(value, depth);
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  const pairLabel = PAIR_LABEL_KEYS.some((labelKey) => typeof record[labelKey] === 'string' && isSecretLabel(record[labelKey] as string));
  for (const [key, child] of Object.entries(value)) {
    const name = key.replace(KEY_DECORATION, '').trim();
    const secretKey = SECRET_KEY_NAME.test(name) || isEnvSecretName(name) || isSecretKeyBySubstring(name);
    const wordKey = !secretKey && isSecretKeyByWord(name);
    const container = child !== null && typeof child === 'object';
    if (isCredentialKey(key)) out[key] = isEmpty(child) ? null : MASKED_VALUE;
    else if (pairLabel && key === 'value' && (container || (typeof child === 'string' && child !== ''))) out[key] = maskAllStrings(child, depth + 1);
    else if (typeof child === 'string' && BARE_KEY_NAME.test(name) && TOKEN_SHAPE.test(child)) out[key] = MASKED_VALUE;
    else if (container && (secretKey || wordKey || CONTAINER_KEY_NAME.test(name) || LOGIN_KEY_NAME.test(name))) out[key] = maskAllStrings(child, depth + 1);
    else if (typeof child === 'string' && child !== '' && secretKey) out[key] = MASKED_VALUE;
    else if (typeof child === 'string' && child.trim() !== '' && CONTAINER_KEY_NAME.test(name) && !PASS_FLAG.test(child.trim())) out[key] = MASKED_VALUE;
    else if (typeof child === 'string' && child.trim() !== '' && wordKey && !PASS_FLAG.test(child.trim())) out[key] = MASKED_VALUE;
    else if (typeof child === 'string' && LOGIN_KEY_NAME.test(name)) {
      // The user name alone stays; in a value of more than one word, a word that looks like a secret goes too.
      const masked = walk(maskCredentialText(`login: ${child}`).slice('login: '.length), depth + 1) as string;
      out[key] = /\s/.test(child.trim()) ? maskLooseTokens(masked) : masked;
    } else if (typeof child === 'string' && isAccessKey(name)) out[key] = maskLooseTokens(walk(child, depth + 1) as string);
    else out[key] = walk(child, depth + 1);
  }
  return out;
}

export interface TextResult {
  content?: Array<{ type: string; text?: string; [key: string]: unknown }>;
  structuredContent?: unknown;
  [key: string]: unknown;
}

/** One text item: JSON is masked by key and by value and keeps its spacing; any other text gets the text mask. */
export function maskTextItem(text: string): string {
  try {
    return JSON.stringify(maskCredentials(JSON.parse(text)), null, text.includes('\n') ? 2 : undefined);
  } catch {
    return maskCredentialText(text);
  }
}

/**
 * Masks a tool result: every text item (JSON by key and value, other text by pattern), the text of
 * an embedded resource, and `structuredContent`. Items that carry no text pass unchanged.
 */
export function maskToolResult<T extends TextResult>(result: T): T {
  const out: TextResult = { ...result };
  if (result.structuredContent !== undefined) out.structuredContent = maskCredentials(result.structuredContent);
  if (Array.isArray(result.content)) {
    out.content = result.content.map((item) => {
      if (item.type === 'text' && typeof item.text === 'string') return { ...item, text: maskTextItem(item.text) };
      const embedded = item.resource as { text?: unknown } | undefined;
      if (item.type === 'resource' && embedded && typeof embedded.text === 'string') {
        return { ...item, resource: { ...embedded, text: maskTextItem(embedded.text) } };
      }
      if (item.type === 'text' || item.type === 'resource') return item;
      // resource_link and every other non-text item: each string field gets the text mask, except binary data.
      const binary = item.type === 'image' || item.type === 'audio';
      const masked: Record<string, unknown> = {};
      for (const [key, field] of Object.entries(item)) {
        if (key === 'type' || (binary && key === 'data')) masked[key] = field;
        else if (typeof field === 'string') masked[key] = maskCredentialText(field);
        else if (field !== null && typeof field === 'object') masked[key] = maskCredentials(field);
        else masked[key] = field;
      }
      // An item with nothing to hide comes back as the same object.
      return JSON.stringify(masked) === JSON.stringify(item) ? item : (masked as typeof item);
    });
  }
  return out as T;
}

/** Masks the text of every part of a resource answer. */
export function maskResourceResult<T extends { contents?: Array<{ text?: unknown; [key: string]: unknown }> }>(result: T): T {
  if (!Array.isArray(result.contents)) return result;
  return {
    ...result,
    contents: result.contents.map((part) => (typeof part.text === 'string' ? { ...part, text: maskTextItem(part.text) } : part)),
  };
}
