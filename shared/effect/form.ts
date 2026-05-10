import type { FormError } from '@nuxt/ui'
import { Either, ParseResult, Schema } from 'effect'

export const validateWithSchema =
  <A, I>(schema: Schema.Schema<A, I>) =>
  (state: unknown): FormError[] => {
    const result = Schema.decodeUnknownEither(schema, { errors: 'all' })(state)
    return Either.match(result, {
      onLeft: error =>
        ParseResult.ArrayFormatter.formatErrorSync(error).map(issue => ({
          name: issue.path.join('.'),
          message: issue.message,
        })),
      onRight: () => [],
    })
  }
