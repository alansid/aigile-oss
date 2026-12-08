-- 流程的「輪到你做／請你判／請你點頭」通知：步驟已經完成或略過、或卡片已結案，卻還掛在「要你回覆」的，一次標為已處理。
-- 只動 request_id 是流程自動發的（flowdoer_／flowv2_ 開頭）、且對應步驟已經過了的；人工發的訊息與還在等的通知不動。
-- 之後平台會在步驟完成、略過、改派、結案時自己收掉，這支只清舊的。
UPDATE notifications SET status = 'acked', acked_at = CURRENT_TIMESTAMP
WHERE status = 'pending' AND message_id IN (
  SELECT m.id FROM messages m
  JOIN card_steps cs ON cs.status IN ('done', 'skipped')
    AND (m.request_id LIKE 'flowdoer!_' || cs.card_seq || '!_' || REPLACE(cs.step_id, '_', '!_') || '!_%' ESCAPE '!'
      OR m.request_id LIKE 'flowv2!_%!_' || cs.card_seq || '!_' || REPLACE(cs.step_id, '_', '!_') || '!_%' ESCAPE '!')
  WHERE m.request_id LIKE 'flow%'
);
UPDATE notifications SET status = 'acked', acked_at = CURRENT_TIMESTAMP
WHERE status = 'pending' AND message_id IN (
  SELECT m.id FROM messages m
  JOIN cards c ON c.status IN ('已完成', '已取消', '已封存')
    AND (m.request_id LIKE 'flowdoer!_' || c.seq || '!_%' ESCAPE '!'
      OR m.request_id LIKE 'flowv2!_ask!_' || c.seq || '!_%' ESCAPE '!'
      OR m.request_id LIKE 'flowv2!_judge!_' || c.seq || '!_%' ESCAPE '!'
      OR m.request_id LIKE 'flowv2!_aichoose!_ask!_' || c.seq || '!_%' ESCAPE '!')
  WHERE m.request_id LIKE 'flow%'
);
