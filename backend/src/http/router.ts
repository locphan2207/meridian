/**
 * A router in sixty lines, because a dependency would be the larger cost.
 *
 * The whole surface is eighteen routes over four resources, all of them
 * `/api/<literal>` with at most one parameter segment. That is small enough
 * that matching is a loop over an array, and the loop is easier to read than
 * the configuration of anything that could replace it.
 *
 * The one behaviour worth writing down: a path that exists but was called with
 * the wrong method answers **405 with an `Allow` header**, not 404. Collapsing
 * the two makes a typo'd method look like a missing route, which is a long
 * afternoon for whoever is holding the client.
 */

import type { Handler } from './context.ts';
import { HttpError } from './respond.ts';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface Route {
	method: Method;
	/** `/api/watchlist/:symbol` split on `/`, empties dropped. */
	segments: string[];
	handler: Handler;
}

export interface Match {
	handler: Handler;
	params: Record<string, string>;
}

const split = (path: string): string[] => path.split('/').filter(Boolean);

export class Router {
	#routes: Route[] = [];

	#add(method: Method, path: string, handler: Handler): this {
		this.#routes.push({ method, segments: split(path), handler });
		return this;
	}

	get = (path: string, handler: Handler) => this.#add('GET', path, handler);
	post = (path: string, handler: Handler) => this.#add('POST', path, handler);
	patch = (path: string, handler: Handler) => this.#add('PATCH', path, handler);
	put = (path: string, handler: Handler) => this.#add('PUT', path, handler);
	delete = (path: string, handler: Handler) => this.#add('DELETE', path, handler);

	/**
	 * Finds the handler for a request.
	 *
	 * Throws rather than returning a miss, for the same reason the routes throw:
	 * the caller's only sensible response to either is to hand the error to
	 * `errorResponse`, and a nullable return would put that branch in the one
	 * place that has the least to say about it.
	 */
	match(method: string, pathname: string): Match {
		const wanted = split(decodeURI(pathname));
		const allowed = new Set<string>();

		for (const route of this.#routes) {
			if (route.segments.length !== wanted.length) continue;

			const params: Record<string, string> = {};
			let matches = true;

			for (let i = 0; i < route.segments.length; i++) {
				const pattern = route.segments[i] as string;
				const actual = wanted[i] as string;

				if (pattern.startsWith(':')) {
					// A parameter matches anything non-empty; validating its *shape* is
					// the route's business, since only the route knows whether it is
					// looking at a ticker or an id.
					params[pattern.slice(1)] = decodeURIComponent(actual);
					continue;
				}
				if (pattern !== actual) {
					matches = false;
					break;
				}
			}

			if (!matches) continue;
			// `HEAD` is served by the `GET` handler; Node drops the body itself.
			if (route.method === method || (method === 'HEAD' && route.method === 'GET')) {
				return { handler: route.handler, params };
			}
			allowed.add(route.method);
		}

		if (allowed.size) {
			// `Allow` rides on the error, so the response builder can set it without
			// knowing anything about routing.
			throw new HttpError(405, `${method} is not allowed here`, {
				code: 'method_not_allowed',
				headers: { Allow: [...allowed, 'OPTIONS'].join(', ') }
			});
		}

		throw new HttpError(404, `No route for ${pathname}`, { code: 'not_found' });
	}
}
