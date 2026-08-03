/**
 * Account-screen form state.
 *
 * No real authentication: the design's own copy says "Simulated data · no live
 * brokerage connection". Submitting just drops you into the terminal.
 */
class AuthState {
	fullName = $state('');
	email = $state('');
	password = $state('');
	passwordShown = $state(false);
	remember = $state(true);

	/** Signup only — the 11px rule hint under the password field. */
	get passwordHintMet(): boolean {
		return this.password.length >= 10;
	}

	reset(): void {
		this.fullName = '';
		this.email = '';
		this.password = '';
		this.passwordShown = false;
	}
}

export const auth = new AuthState();
