# Create Flowchart Tool - Natural Language Test Prompts

This document contains real-world test prompts where users ask for flowcharts in natural language (not Mermaid syntax). The LLM should understand these requests, generate appropriate Mermaid syntax internally, and create the flowchart.

## Basic Flowchart Requests

### Test 1: Simple Process Flow
**User Prompt**: `Create a flowchart showing how to make coffee`

**Expected**: A flowchart with steps like: Start → Grind beans → Add water → Brew → Pour → End

---

### Test 2: Decision Flow
**User Prompt**: `Draw a flowchart for user login`

**Expected**: A flowchart with decision points: Login page → Enter credentials → Valid? → Dashboard / Error message

---

### Test 3: Simple Sequential Steps
**User Prompt**: `Show me a flowchart with three steps: input, process, output`

**Expected**: Three nodes in sequence: Input → Process → Output

---

## Business Process Flows

### Test 4: Order Processing
**User Prompt**: `Create a flowchart for processing customer orders`

**Expected**: Order received → Validate → Payment → Ship → Complete

---

### Test 5: Approval Workflow
**User Prompt**: `Draw a flowchart showing an approval process`

**Expected**: Submit → Review → Approved? → Yes: Approve / No: Reject → Notify

---

### Test 6: Customer Support
**User Prompt**: `Create a customer support ticket flowchart`

**Expected**: Ticket created → Assign → Priority check → Resolve → Close

---

## Technical/Software Flows

### Test 7: Code Deployment
**User Prompt**: `Show me a flowchart for deploying code`

**Expected**: Commit → Tests → Build → Deploy → Verify

---

### Test 8: Authentication Flow
**User Prompt**: `Create a user authentication flowchart`

**Expected**: Login → Validate credentials → Valid? → Session / Error

---

### Test 9: API Request Flow
**User Prompt**: `Draw a flowchart showing how an API request is processed`

**Expected**: Request → Validate → Process → Response / Error

---

## Decision Trees

### Test 10: Simple Decision
**User Prompt**: `Create a flowchart with a yes/no decision`

**Expected**: Start → Question → Yes branch → No branch → End

---

### Test 11: Multiple Decisions
**User Prompt**: `Show me a flowchart with multiple decision points`

**Expected**: Multiple diamond nodes with branches

---

### Test 12: Complex Decision Tree
**User Prompt**: `Create a flowchart for a complex decision process`

**Expected**: Multiple decision nodes with various branches

---

## Loops and Iterations

### Test 13: Simple Loop
**User Prompt**: `Create a flowchart showing a loop`

**Expected**: Start → Process → Check → Loop back if not complete → End if complete

---

### Test 14: Retry Logic
**User Prompt**: `Draw a flowchart with retry logic`

**Expected**: Attempt → Success? → Yes: Done / No: Retry → Max retries? → Fail

---

## Real-World Scenarios

### Test 15: E-commerce Checkout
**User Prompt**: `Create a flowchart for online checkout`

**Expected**: Add to cart → Review → Payment → Confirm → Ship

---

### Test 16: Password Reset
**User Prompt**: `Show me a password reset flowchart`

**Expected**: Request reset → Email sent → Click link → Enter new password → Confirm

---

### Test 17: Account Registration
**User Prompt**: `Create a user registration flowchart`

**Expected**: Start → Enter details → Validate → Create account → Email verification → Complete

---

### Test 18: Product Return
**User Prompt**: `Draw a flowchart for product returns`

**Expected**: Request return → Check eligibility → Approve → Process refund → Complete

---

## Educational/Instructional

### Test 19: Learning Process
**User Prompt**: `Create a flowchart showing a learning process`

**Expected**: Start → Study → Practice → Test → Pass? → Complete / Retry

---

### Test 20: Problem Solving
**User Prompt**: `Show me a problem-solving flowchart`

**Expected**: Problem → Analyze → Solutions → Evaluate → Implement → Review

---

## Complex Multi-Path Flows

### Test 21: Parallel Paths
**User Prompt**: `Create a flowchart with parallel processing paths`

**Expected**: Start → Branch to multiple paths → Converge → End

---

### Test 22: Multiple Endpoints
**User Prompt**: `Draw a flowchart with multiple possible endings`

**Expected**: Start → Multiple decision branches → Different end points

---

## Edge Cases and Ambiguities

### Test 23: Vague Request
**User Prompt**: `Create a flowchart`

**Expected**: LLM should ask for clarification or create a simple default flowchart

---

### Test 24: Very Specific Request
**User Prompt**: `Create a flowchart showing: user clicks button → system validates input → if valid show success message else show error → end`

**Expected**: Exact flow as specified

---

### Test 25: Domain-Specific
**User Prompt**: `Create a flowchart for a medical diagnosis process`

**Expected**: Symptoms → Tests → Diagnosis → Treatment → Follow-up

---

## Shape-Specific Requests

### Test 26: Request Specific Shapes
**User Prompt**: `Create a flowchart using diamonds for decisions and rectangles for processes`

**Expected**: Proper shape mapping (diamonds for decisions, rectangles for processes)

---

### Test 27: Visual Style Request
**User Prompt**: `Create a flowchart that's easy to read with clear decision points`

**Expected**: Well-structured flowchart with proper decision diamonds

---

## Integration with Canvas Context

### Test 28: Reference Existing Content
**User Prompt**: `Create a flowchart next to the existing diagram`

**Expected**: Flowchart created at appropriate location (viewport-aware)

---

### Test 29: Multiple Flowcharts
**User Prompt**: `Create two flowcharts: one for login and one for signup`

**Expected**: Two separate flowcharts created (may require multiple tool calls)

---

## Natural Language Variations

### Test 30: Imperative Form
**User Prompt**: `Make a flowchart for user registration`

**Expected**: Registration flowchart

---

### Test 31: Question Form
**User Prompt**: `Can you show me a flowchart for order processing?`

**Expected**: Order processing flowchart

---

### Test 32: Descriptive Request
**User Prompt**: `I need a visual representation of our customer onboarding process`

**Expected**: Customer onboarding flowchart

---

## Testing Checklist

When testing natural language prompts, verify:

- [ ] LLM correctly interprets the natural language request
- [ ] LLM generates appropriate Mermaid syntax
- [ ] Flowchart appears correctly on canvas
- [ ] Shapes are appropriate (diamonds for decisions, etc.)
- [ ] Flow logic matches user intent
- [ ] Labels are meaningful (not just node IDs)
- [ ] Flowchart is centered at viewport
- [ ] Tool is called only once (no retry loops)
- [ ] Response message explains what was created

---

## Common Issues to Watch For

1. **LLM generates invalid Mermaid syntax** - Should handle gracefully with error message
2. **LLM calls tool multiple times** - Should stop after success
3. **LLM creates overly complex flowcharts** - Should match user's request complexity
4. **Labels are unclear** - Should use descriptive labels, not just IDs
5. **Wrong shape types** - Decisions should be diamonds, processes rectangles
6. **Missing arrows/labels** - All connections should be visible

---

## Notes

- These prompts test the LLM's ability to translate natural language to Mermaid syntax
- The tool itself doesn't need to understand natural language - that's the LLM's job
- Focus on verifying the end-to-end flow: User request → LLM understanding → Mermaid generation → Tool execution → Canvas result
- Some prompts may be ambiguous - verify the LLM asks for clarification or makes reasonable assumptions

