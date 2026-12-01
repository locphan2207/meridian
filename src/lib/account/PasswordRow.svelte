<script lang="ts">
	/**
	 * Security's Password row (design §4, "Password") — #327's to fill.
	 *
	 * It will read "Changed Oct 31, 2026" from `ApiUser.passwordUpdatedAt` and
	 * open the inline change form. Until that operation exists on the server
	 * the row draws nothing: a Change button that could not change anything
	 * would be a control that lies. Mounted in its place in `SecuritySection`
	 * so the task that builds it edits this file (and its props) alone.
	 */
</script>
