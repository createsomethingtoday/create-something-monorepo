// Sign-in only. The frame closes when the identity provider posts the result.
const IDP_ORIGIN = 'https://login.idp.example';

export function showSignIn() {
  const frame = document.createElement('iframe');
  frame.src = `${IDP_ORIGIN}/authorize?client=gridmark`;
  frame.title = 'Sign in to Gridmark';
  document.getElementById('signin-slot')!.appendChild(frame);
}
