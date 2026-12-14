"""The eight waste categories SegreGate's classifier knows, and how each one
maps to the four streams Ajmera Infinity actually collects.

Every category is backed by real images in the public datasets listed below.
A category with no training data would just be a confident lie, so the set is
chosen from what the data supports and what an Indian household separates.
Anything the model is unsure about falls through to the vision-LLM instead.
"""

# category -> (society stream, label shown to the resident, handling note)
CATEGORIES = {
    "food_waste": ("wet", "Food waste",
                   "Kitchen scraps, peels, leftovers and garden trimmings go to composting."),
    "paper":      ("dry", "Paper and cardboard",
                   "Keep it clean and dry. Flatten boxes so they take less room."),
    "plastic":    ("dry", "Plastic",
                   "Rinse and dry it first, so it doesn't spoil the rest of the batch."),
    "glass":      ("dry", "Glass",
                   "Rinse it. If it is broken, wrap it in newspaper and tell the collector."),
    "metal":      ("dry", "Metal",
                   "Rinse cans and foil. Flatten them if you can."),
    "textile":    ("dry", "Cloth and footwear",
                   "Clean cloth and shoes go to the society donation drive, not the bin."),
    "e_waste":    ("hazardous", "E-waste",
                   "Never in a bin. Hand batteries, bulbs and electronics to the collector."),
    "sanitary":   ("reject", "Sanitary and reject",
                   "Wrap it in newspaper and hand it over separately."),
}

CLASSES = sorted(CATEGORIES)  # fixed, alphabetical: this is the model's output order

# --- source folder name (lowercased) -> our category -------------------------

# UdaraChamidu/Garbage-Classification-with-12-classes (~15k images)
KAGGLE12 = {
    "biological": "food_waste",
    "paper": "paper",
    "cardboard": "paper",
    "plastic": "plastic",
    "glass": "glass",
    "white-glass": "glass",
    "brown-glass": "glass",
    "green-glass": "glass",
    "metal": "metal",
    "clothes": "textile",
    "shoes": "textile",
    "battery": "e_waste",
    "trash": "sanitary",
}

# viola77data/recycling-dataset (~3.1k images) - everyday packaging variety
VIOLA77 = {
    "paper": "paper",
    "cardboard": "paper",
    "paper towel": "sanitary",
    "soft plastics": "plastic",
    "hard plastic": "plastic",
    "polystyrene": "plastic",
    "takeaway cups": "plastic",
    "disposable plates": "plastic",
    "glass": "glass",
    "aluminium": "metal",
    "batteries": "e_waste",
}

# garythung/trashnet (~2.5k images)
TRASHNET = {
    "paper": "paper",
    "cardboard": "paper",
    "plastic": "plastic",
    "glass": "glass",
    "metal": "metal",
    "trash": "sanitary",
}
