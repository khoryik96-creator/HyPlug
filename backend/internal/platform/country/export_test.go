package country

import "maps"

// AlsoCalled is every country's other names, for the test that compares them with the web's.
func AlsoCalled() map[string]string { return maps.Clone(alsoCalled) }
