export default defineEventHandler((event) => {
	setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
	setResponseHeader(event, 'Referrer-Policy', 'strict-origin-when-cross-origin')
	setResponseHeader(event, 'X-Frame-Options', 'DENY')
	setResponseHeader(event, 'Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=(), usb=()')
	setResponseHeader(event, 'Cross-Origin-Opener-Policy', 'same-origin-allow-popups')
	setResponseHeader(event, 'X-Permitted-Cross-Domain-Policies', 'none')

	const path = typeof event?.path === 'string' ? event.path : ''
	if (path.startsWith('/api/') || path === '/preview' || path.startsWith('/preview/') || path === '/404.html')
		setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
	if (path === '/404.html')
		setResponseHeader(event, 'Cache-Control', 'no-store')
})
