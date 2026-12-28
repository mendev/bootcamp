Feature: Add a task
  As a team member
  I want to add tasks to the board
  So that the team can see what needs doing

  Scenario: Add a task with an assignee
    Given I open the task board
    When I add a task "Book the meeting room" assigned to "omer"
    Then I see the task "Book the meeting room" with status "todo" assigned to "omer"
