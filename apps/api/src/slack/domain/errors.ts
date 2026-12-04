/** Business errors of the Slack integration. Messages are user-facing (French). */

/** Bad setting value (offset, time, channel, template length). */
export class InvalidSlackSettingsError extends Error {}

/** The template lacks some mandatory variables. */
export class IncompleteTemplateError extends Error {
  constructor(readonly missing: string[]) {
    super(`Message incomplet : il manque ${missing.join(', ')}.`);
  }
}

/** The server has no Slack bot token. */
export class SlackNotConfiguredError extends Error {
  constructor() {
    super("Slack n'est pas configuré sur le serveur (jeton manquant).");
  }
}

/** No public channel of the workspace has this name or id. */
export class SlackChannelNotFoundError extends Error {
  constructor() {
    super(
      "Canal introuvable dans l'espace Slack (canaux publics, ou privés où l'appli a été invitée).",
    );
  }
}

/** Outside production, only private channels may be used: a public one would spam the club's members. */
export class SlackPublicChannelForbiddenError extends Error {
  constructor() {
    super(
      'Environnement de test : seuls les canaux Slack privés sont autorisés (pour ne pas polluer les canaux publics du club).',
    );
  }
}

/** The app is not in the channel: someone must invite it. */
export class SlackNotInChannelError extends Error {
  constructor() {
    super("L'appli n'est pas dans ce canal : invite-la d'abord (/invite).");
  }
}

/** Any other failure of the Slack API. `reason` is Slack's error code, for the logs. */
export class SlackApiError extends Error {
  constructor(readonly reason: string) {
    super('Slack a refusé la requête.');
  }
}

/** The bot token lacks a scope (e.g. `files:write` to attach the GPX files): reinstall the app after adding it. */
export class SlackMissingScopeError extends SlackApiError {
  constructor(readonly scope?: string) {
    super('missing_scope');
    this.message = `Il manque une autorisation à l'appli Slack${scope ? ` (« ${scope} »)` : ''} : ajoute-la dans les « Bot scopes » puis réinstalle l'appli.`;
  }
}
