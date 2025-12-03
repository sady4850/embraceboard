# Create Flowchart Tool - Test Prompts

This document contains test prompts to verify the `create_flowchart` tool implementation. Test prompts are organized by category and complexity.

## Basic Functionality Tests

### Test 1: Simple Two-Node Flowchart
**Prompt**: `Create a flowchart showing: Start -> End`

**Expected**: Two rectangles connected by an arrow, properly laid out and centered.

---

### Test 2: Basic Decision Flow
**Prompt**: `Create a flowchart for boiling water`

**Expected**: A flowchart with multiple nodes showing the process of boiling water, with decision diamonds and labeled edges.

---

### Test 3: Simple Process Flow
**Prompt**: `Draw a flowchart with three steps: Input -> Process -> Output`

**Expected**: Three rectangles in sequence with arrows between them.

---

## Shape Type Tests

### Test 4: All Shape Types
**Prompt**: `Create a flowchart showing different shapes: rectangle, diamond decision, rounded box, circle, and stadium shape`

**Expected**: Flowchart containing:
- Rectangle: `A[Rectangle]`
- Diamond: `B{Decision}`
- Ellipse/Rounded: `C(Rounded)`
- Circle: `D((Circle))`
- Stadium: `E([Stadium])`

---

### Test 5: Rectangle Shape
**Prompt**: `Create a flowchart with rectangular boxes: Start[Begin] --> Process[Do Work] --> End[Finish]`

**Expected**: Three rectangles with arrows.

---

### Test 6: Diamond Decision Shape
**Prompt**: `Create a decision flowchart: Start --> Decision{Is it ready?} --> End`

**Expected**: Rectangle → Diamond → Rectangle with arrows.

---

### Test 7: Circle Shape
**Prompt**: `Create a flowchart with circular nodes: A((Start)) --> B((Process)) --> C((End))`

**Expected**: Three circles connected by arrows.

---

### Test 8: Stadium Shape
**Prompt**: `Create a flowchart with stadium shapes: A([Start]) --> B([Process]) --> C([End])`

**Expected**: Three stadium-shaped nodes (rounded rectangles) connected by arrows.

---

## Direction Tests

### Test 9: Top-Down (TD) Direction
**Prompt**: `Create a top-down flowchart: Start --> Middle --> End`

**Expected**: Nodes arranged vertically (top to bottom).

---

### Test 10: Left-Right (LR) Direction
**Prompt**: `Create a left-to-right flowchart showing: Input --> Process --> Output`

**Expected**: Nodes arranged horizontally (left to right).

---

### Test 11: Bottom-Top (BT) Direction
**Prompt**: `Create a bottom-to-top flowchart: Bottom --> Middle --> Top`

**Expected**: Nodes arranged vertically (bottom to top).

---

### Test 12: Right-Left (RL) Direction
**Prompt**: `Create a right-to-left flowchart: End --> Middle --> Start`

**Expected**: Nodes arranged horizontally (right to left).

---

## Edge Label Tests

### Test 13: Labeled Arrows
**Prompt**: `Create a flowchart: Start -->|Yes| Process -->|Success| End`

**Expected**: Arrows with labels "Yes" and "Success" positioned along the edges.

---

### Test 14: Decision with Labeled Branches
**Prompt**: `Create a decision flowchart: Start --> Decision{Ready?} -->|Yes| End1 -->|No| End2`

**Expected**: Diamond decision node with two labeled branches.

---

### Test 15: Multiple Labeled Edges
**Prompt**: `Create a flowchart with labeled paths: A -->|Path 1| B -->|Path 2| C -->|Path 3| D`

**Expected**: Multiple arrows with distinct labels.

---

### Test 16: Lines Without Arrows
**Prompt**: `Create a flowchart with lines: A --- B --- C`

**Expected**: Nodes connected by lines (no arrowheads).

---

### Test 17: Mixed Arrows and Lines
**Prompt**: `Create a flowchart: A --> B --- C --> D`

**Expected**: Mix of arrows and lines.

---

## Complex Flowchart Tests

### Test 18: Multi-Path Decision Tree
**Prompt**: `Create a complex decision tree flowchart with multiple branches and decisions`

**Expected**: A flowchart with multiple decision nodes and branching paths.

---

### Test 19: Process with Loops
**Prompt**: `Create a flowchart showing a loop: Start --> Process --> Check{Complete?} -->|No| Process -->|Yes| End`

**Expected**: Flowchart with a loop back to Process node.

---

### Test 20: Parallel Paths
**Prompt**: `Create a flowchart with parallel paths: Start --> Path1 --> End1 and Start --> Path2 --> End2`

**Expected**: Flowchart with branching and merging paths.

---

### Test 21: Real-World Business Process
**Prompt**: `Create a flowchart for customer order processing: Order Received --> Validate{Valid?} -->|Yes| Process Payment --> Ship Order --> Order Complete`

**Expected**: Business process flowchart with decision points.

---

### Test 22: Technical Workflow
**Prompt**: `Create a flowchart for code deployment: Code Commit --> Run Tests{Pass?} -->|Yes| Build --> Deploy -->|No| Fix Issues`

**Expected**: Technical workflow with decision and loop.

---

## Edge Cases

### Test 23: Single Node
**Prompt**: `Create a flowchart with just one node: Start[Begin]`

**Expected**: Single node (may need special handling or error).

---

### Test 24: Self-Loop
**Prompt**: `Create a flowchart with a self-loop: A --> A`

**Expected**: Node with arrow pointing back to itself.

---

### Test 25: Long Labels
**Prompt**: `Create a flowchart with long text labels: A[This is a very long label that should wrap or resize appropriately] --> B[Another long label here]`

**Expected**: Nodes sized appropriately for long text.

---

### Test 26: Special Characters in Labels
**Prompt**: `Create a flowchart: A[Start & End] --> B{Yes/No?} --> C[Price: $100]`

**Expected**: Labels with special characters rendered correctly.

---

### Test 27: Empty Labels
**Prompt**: `Create a flowchart: A[] --> B[]`

**Expected**: Nodes with empty labels (should use node ID or handle gracefully).

---

### Test 28: Inline Definitions
**Prompt**: `Create a flowchart using inline definitions: A[Start] --> B[Process] --> C[End]`

**Expected**: Nodes defined inline in edges, properly parsed.

---

### Test 29: Mixed Inline and Standalone Definitions
**Prompt**: `Create a flowchart: A[Start] --> B and B --> C[End]`

**Expected**: Mix of inline and standalone node definitions.

---

## Real-World Scenarios

### Test 30: User Authentication Flow
**Prompt**: `Create a flowchart for user login: Login Page --> Validate Credentials{Valid?} -->|Yes| Dashboard -->|No| Error Message`

**Expected**: Authentication flow with decision point.

---

### Test 31: E-commerce Checkout
**Prompt**: `Create a checkout flowchart: Add to Cart --> Review Cart --> Payment{Payment OK?} -->|Yes| Confirm Order -->|No| Payment Error`

**Expected**: E-commerce flow with decision and error handling.

---

### Test 32: Software Development Lifecycle
**Prompt**: `Create a flowchart for SDLC: Requirements --> Design --> Development --> Testing{Pass?} -->|Yes| Deploy -->|No| Fix Bugs`

**Expected**: SDLC flowchart with testing loop.

---

### Test 33: Customer Support Flow
**Prompt**: `Create a customer support flowchart: Ticket Received --> Assign{Urgent?} -->|Yes| Priority Queue -->|No| Normal Queue --> Resolve`

**Expected**: Support workflow with priority routing.

---

## Stress Tests

### Test 34: Large Flowchart (10+ nodes)
**Prompt**: `Create a large flowchart with at least 10 nodes showing a complex process`

**Expected**: Large flowchart with proper layout and no overlapping nodes.

---

### Test 35: Dense Connections
**Prompt**: `Create a flowchart where one node connects to many others: A --> B, A --> C, A --> D, A --> E`

**Expected**: Multiple edges from single node, properly laid out.

---

### Test 36: Deep Hierarchy
**Prompt**: `Create a deep flowchart: Level1 --> Level2 --> Level3 --> Level4 --> Level5 --> Level6`

**Expected**: Deep vertical hierarchy properly spaced.

---

## Error Handling Tests

### Test 37: Invalid Syntax (should handle gracefully)
**Prompt**: `Create a flowchart: invalid syntax here`

**Expected**: Error message indicating parse failure, not a crash.

---

### Test 38: Empty Input
**Prompt**: `Create a flowchart`

**Expected**: Error message or request for Mermaid syntax.

---

### Test 39: Missing Direction
**Prompt**: `Create a flowchart: A --> B`

**Expected**: Should work (may default to TD) or show error if direction required.

---

## Visual Verification Tests

### Test 40: Centering at Viewport
**Prompt**: `Create a flowchart: Start --> End`

**Expected**: Flowchart centered at current viewport center.

---

### Test 41: Element Grouping
**Prompt**: `Create a flowchart: A --> B --> C`

**Expected**: All elements grouped together (can be moved/deleted as unit).

---

### Test 42: Arrow Bindings
**Prompt**: `Create a flowchart: A --> B`

**Expected**: Arrows properly bound to nodes (move with nodes).

---

### Test 43: Text Bindings
**Prompt**: `Create a flowchart: A[Label] --> B[Label]`

**Expected**: Text labels properly bound to shapes (move with shapes).

---

## Combination Tests

### Test 44: All Features Combined
**Prompt**: `Create a comprehensive flowchart with different shapes, directions, and labeled edges: Use rectangles, diamonds, circles, and include labeled arrows`

**Expected**: Flowchart using all supported features.

---

### Test 45: Complex Real-World Example
**Prompt**: `Create a flowchart for a restaurant order system: Customer Orders --> Kitchen{Available?} -->|Yes| Prepare Food --> Serve -->|No| Wait List --> Notify Customer`

**Expected**: Complex flowchart with multiple shapes, decisions, and labeled paths.

---

## Testing Checklist

When testing, verify:

- [ ] Flowchart appears on canvas
- [ ] Nodes are properly positioned (no overlaps)
- [ ] Arrows connect correct nodes
- [ ] Labels appear correctly on nodes
- [ ] Edge labels appear correctly
- [ ] Flowchart is centered at viewport
- [ ] All elements are grouped together
- [ ] Arrows move with nodes when dragged
- [ ] Text moves with shapes when dragged
- [ ] Different shapes render correctly (rectangle, diamond, ellipse, circle, stadium)
- [ ] Different directions work (TD, LR, BT, RL)
- [ ] Error messages are clear for invalid syntax
- [ ] Large flowcharts don't crash
- [ ] Element IDs are unique (no collisions)

---

## Quick Test Suite (Essential Tests)

Run these first to verify basic functionality:

1. **Test 1**: Simple Two-Node Flowchart
2. **Test 4**: All Shape Types
3. **Test 9**: Top-Down Direction
4. **Test 10**: Left-Right Direction
5. **Test 13**: Labeled Arrows
6. **Test 18**: Multi-Path Decision Tree
7. **Test 40**: Centering at Viewport
8. **Test 41**: Element Grouping

---

## Notes

- All prompts should be tested in a canvas room where the bot is connected
- Verify that elements appear correctly in Excalidraw
- Check that elements can be selected, moved, and deleted
- Verify that the tool returns success response with element counts
- Test error handling with invalid Mermaid syntax
- Check logs for any errors during execution

