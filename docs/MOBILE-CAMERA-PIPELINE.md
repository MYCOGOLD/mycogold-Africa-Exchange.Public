# Phase 2 — Mobile camera and produce media pipeline

## Capture UX

- The Add Produce modal requests the rear camera with `navigator.mediaDevices.getUserMedia` and `facingMode: environment`.
- A native file input with `accept="image/*" capture="environment"` remains available as a fallback for mobile browsers without camera-stream support or when permission is denied.
- A seller can capture or select up to six photos for one listing.
- Camera tracks are stopped when the modal closes or the component unmounts.
- Each photo is previewed and can be removed before submission.

## Network budget

- Client-side processing re-encodes images to JPEG, corrects orientation through browser decoding, scales to a maximum width of 1600 px, and iteratively lowers quality/resolution until the output is at most 409,600 bytes.
- The server independently checks the uploaded file signature, validates dimensions, strips metadata through Sharp re-encoding, and enforces the same 409,600-byte maximum.
- The Storage bucket also enforces a 409,600-byte object limit and accepts JPEG/WebP only.
- Six photos therefore have a maximum compressed image payload of 2.4 MiB, excluding request overhead.

## Upload trust boundary

1. The browser compresses each photo.
2. The browser sends each compressed photo to `POST /api/listings/photo` with its current Supabase access token.
3. The Node.js route verifies the token with Supabase Auth, consumes the existing per-user upload rate limit, inspects file signatures, decodes and re-encodes the image, then writes to `produce-listings` with a server-only credential.
4. The route returns a user-scoped object path and actual server output size.
5. The browser creates the pending listing using the first image as `photo_path`, then records all six-or-fewer media objects in `listing_media`.
6. If listing or media metadata persistence fails, the browser calls the authenticated DELETE cleanup endpoint. The endpoint only removes paths under the authenticated user's UUID folder.

## Database and Storage controls

- `listing_media` has RLS enabled, owner-scoped pending-listing inserts/deletes, and reads for the owner or active listings.
- A database trigger rejects media metadata unless the object already exists in `produce-listings`.
- Storage writes remain server-mediated. Restrictive RLS policies explicitly deny browser INSERT, UPDATE and DELETE operations; only the server credential performs writes.
- The existing `produce-listings` bucket remains public-read for compatibility with current marketplace image URLs. Public bucket reads do not imply public upload permission.

## Operational limits and follow-up

- Existing upload rate limiting is 10 objects per user per hour. A six-photo listing consumes six of those uploads.
- This phase implements still photos. Video capture, transcoding, duration/size limits, and video playback are not included in this migration.
- The listing's first photo remains in `listings.photo_path` for compatibility. The full gallery is persisted in `listing_media`; listing-detail gallery rendering is a subsequent UI integration task.
- Validate camera permissions on HTTPS using Android Chrome and iOS Safari, including camera denial, cancellation, slow-network retries, and interrupted uploads.
