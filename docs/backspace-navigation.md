# Backspace navigation

Backspace closes overlays first, restores menu-opened screens, or leaves the top-menu focus according to the existing menu rules. In the unfinished selection flow it now goes back one screen:

- categories -> intro;
- movie selection -> categories (the former category remains preselected);
- camera confirmation -> same movie, without confirmation;
- limited/unlimited choice -> same movie;
- platform choice -> limited/unlimited, or camera confirmation when camera mode is active.

It never finalizes a choice, records a No, or interrupts an active viewing. Busy transitions consume the key without navigating, and repeat events cannot skip several screens. Inputs, selects, textareas and editable content keep ordinary deletion. Escape behavior is unchanged.

Tests: VM transition tests for all unfinished selection steps and active-viewing protection; menu handler test for text-field preservation. Public browser test of categories back to intro and overlay close. Real remote requires PowerToys mapping to Backspace rather than Esc.
