import { Context } from 'effect'

export class UserSession extends Context.Tag('app/UserSession')<
  UserSession,
  { readonly userId: string }
>() {}
