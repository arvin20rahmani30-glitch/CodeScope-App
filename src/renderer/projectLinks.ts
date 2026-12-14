/** Official public CodeScope project destinations. */
export const GITHUB_REPOSITORY_URL = 'https://github.com/arvin20rahmani30-glitch/CodeScope-App';
export const CONTACT_EMAIL = '';

export const PROJECT_LINKS = {
  repository: GITHUB_REPOSITORY_URL,
  releases: `${GITHUB_REPOSITORY_URL}/releases`,
  issues: `${GITHUB_REPOSITORY_URL}/issues`,
  discussions: '',
  contact: CONTACT_EMAIL ? `mailto:${CONTACT_EMAIL}` : '',
} as const;
