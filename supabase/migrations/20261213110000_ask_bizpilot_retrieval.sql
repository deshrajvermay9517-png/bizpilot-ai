CREATE OR REPLACE FUNCTION public.match_knowledge_chunks(
    query_embedding extensions.vector(384),
    match_count INTEGER DEFAULT 6
)
RETURNS TABLE (
    document_id UUID,
    file_name TEXT,
    page_number INTEGER,
    content TEXT,
    similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
    SELECT
        chunk.document_id,
        document.file_name,
        NULLIF(chunk.metadata ->> 'page_number', '')::INTEGER AS page_number,
        chunk.content,
        1 - (chunk.embedding OPERATOR(extensions.<=>) query_embedding) AS similarity
    FROM public.knowledge_chunks AS chunk
    INNER JOIN public.knowledge_documents AS document
        ON document.id = chunk.document_id
       AND document.user_id = chunk.user_id
    WHERE auth.uid() IS NOT NULL
      AND chunk.user_id = auth.uid()
      AND document.user_id = auth.uid()
      AND document.status = 'ready'
    ORDER BY chunk.embedding OPERATOR(extensions.<=>) query_embedding ASC
    LIMIT GREATEST(LEAST(COALESCE(match_count, 6), 10), 1);
$$;

REVOKE ALL ON FUNCTION public.match_knowledge_chunks(extensions.vector, INTEGER)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_knowledge_chunks(extensions.vector, INTEGER)
    TO authenticated;
