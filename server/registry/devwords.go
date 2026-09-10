package registry

import (
	"math/rand/v2"
)

// devWords is a small themed word list used only by the developer-mode "Fill with gibberish"
// command (issue 78, ADR 0017). Real-ish words keep hand-testing legible — recap rows and
// scoreboards read naturally in screenshots — while still being obviously throwaway Entries.
// Never used for real gameplay; only reachable when the server runs with HAT_DEV_MODE set.
var devWords = []string{
	"otter", "walrus", "penguin", "cactus", "teapot", "lantern", "comet", "waffle",
	"banjo", "goblin", "meadow", "pretzel", "harbor", "velvet", "marble", "thunder",
	"cinnamon", "compass", "dolphin", "igloo", "juniper", "kettle", "lemur", "mango",
	"noodle", "octopus", "pickle", "quokka", "raccoon", "saffron", "tulip", "umbrella",
	"violin", "wombat", "xylophone", "yak", "zeppelin", "acorn", "biscuit", "chestnut",
}

// randomDevWord returns a random themed word for a generated dev Entry (issue 78).
func randomDevWord() string {
	//nolint:gosec // gibberish dev Entries are non-security; a weak RNG is fine and dev-only.
	return devWords[rand.IntN(len(devWords))]
}
