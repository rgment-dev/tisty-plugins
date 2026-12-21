# Reviews

A plugin that asks for a critical permission needs the maker's signature over
its exact package. It is made on the maker's own computer, and only the result
is kept here, as `<id>-<version>.json`.

When one is missing, the signing job stops and says the fingerprint of the
package it needs a review of. With the file on `main`, run that job again from
the start: `Publish a plugin`, with the same id, version and commit.
