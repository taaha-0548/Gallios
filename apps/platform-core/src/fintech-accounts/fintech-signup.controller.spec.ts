import { SIGN_UP_EXAMPLE } from './fintech-signup.controller';
import { parseSignUp } from './signup-validation';

describe('sign-up Swagger example', () => {
  it('is a body the call accepts, so "Try it out" works', () => {
    expect(parseSignUp(SIGN_UP_EXAMPLE)).toEqual(SIGN_UP_EXAMPLE);
  });
});
