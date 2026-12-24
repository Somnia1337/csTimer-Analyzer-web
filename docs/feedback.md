# User Feedback

All user feedbacks, interpretation and completion status will be documented in this file.

## Completion Status

### 📝 Planned

```

```

### ✅ Implemented

```
#1 #2 #4 #5 #7
```

### ❌ Rejected

```
#3 #6
```

## Feedbacks

> `2025-04-17` 希望可以对每个分组每天或者分组内最近多少吧的成绩进行统计，并且在计算选中范围（比如今天）的成绩的平均值时可以有排除 DNF 的选项

- ✅ `#1` Add: new analysis option to stat by date (option to ignore DNFs).
- ✅ `#2` Add: new analysis option to stat recent solves.

> `2025-04-17` 希望做一个侧栏放 database，可以在网页任意位置选择想看的分组，以及一个回到顶部按钮

- ❌ `#3` Add: a sidebar for backtracking past reports.
- ✅ `#4` Add: a floating navigator to jump between sessions.
- ✅ `#5` Add: a back-to-top button.

The report layout changed in 0.16.0. Click the session name to search or switch sessions. Switching sessions returns to the top of the report. The floating navigator and separate back-to-top button are no longer shown.

> `2025-05-11` 折线图能不能做成半对数图，也就是横轴是练习量的对数

- ❌ `#6` Change: use a logarithmic scale for the x-axis on trending charts.

> `2026-03-29` 希望可以增加一个分析分组内含 dnf 的平均成绩分析（就是把 dnf 的成绩当成正常成绩算平均），这对我们盲拧玩家真的很重要

- ✅ `#7` Add: new analysis option to treat DNF records as OK.
