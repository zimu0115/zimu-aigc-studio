"""写提示词没成时，从对方说的话里认出原因。和总台 tasks.py 开头那张表一样。"""
FAILS = [('login', r'not logged in|login required|authentication required|please (?:log|sign) in|\b401\b|unauthorized|unauthenticated|failed to authenticate|session expired|please run /login|use /login|no model configured|没有本地.{0,12}登录|(?:尚未|还没有|没有|未)登录'),
         ('busy', r'no capacity available|model is overloaded|\boverloaded\b'),
         ('model', r'issue with the selected model|(?:unknown|invalid|unsupported) model|model.{0,80}(?:does not exist|not (?:found|supported|exist|available)|no access)'),
         ('quota', r'usage limit|session limit|weekly limit|hit your .{0,20}limit|limit reached|quota|rate.?limit|resource.?exhausted|\b429\b|\b402\b|insufficient.{0,20}(?:credit|balance)|额度.{0,6}(?:不足|用完|耗尽|上限)|余额不足|积分不足'),
         ('policy', r'content policy|safety system|safety filter|moderation|prohibited content|blocked by'),
         ('network', r'network|connection|timed? ?out|\b50[0234]\b|unavailable|stream disconnected')]
