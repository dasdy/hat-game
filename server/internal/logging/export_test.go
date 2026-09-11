package logging

// Internals exposed to the external test package (logging_test), so the package's own API
// stays limited to what the server actually calls.
var (
	ParseLevel  = parseLevel
	ParseFormat = parseFormat
)

const FormatJSON = logFormatJSON
