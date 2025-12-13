# Create Mindmap Test Prompts

Use these prompts to manually verify the `create_mindmap` tool end-to-end.

- `Create a mindmap with root "Project" and children: Planning, Execution, Review`
- `Make a mindmap: Root -> Design -> UX, UI ::icon(fa fa-eye)`
- `Generate a mindmap of a meal: Meal -> Starter -> Main -> Dessert`
- `Mindmap a book outline: Book -> Intro -> Chapters -> Conclusion`
- `Create a two-level mindmap showing Company -> Engineering -> Backend, Frontend`
- `Plan a vacation: Trip -> Flights, Hotels, Packing -> Activities -> Food, Sights`
- `Mindmap product strategy: Product -> Vision -> Goals -> Metrics -> Experiments`
- `Course outline: Course -> Modules -> Lessons -> Quizzes -> Project`
- `Team structure with icons: Org -> Eng ::icon(fa fa-code), Design ::icon(fa fa-pencil), Sales ::icon(fa fa-phone)`
- `Release checklist: Release -> Code Freeze -> Regression Tests -> Deploy -> Postmortem`

Failure cases to try:
- Missing root or multiple roots
- Jumping levels (e.g., level 3 child without a level 2 parent)
- Empty labels or icons only
