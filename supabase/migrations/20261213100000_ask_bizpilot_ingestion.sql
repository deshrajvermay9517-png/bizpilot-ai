ALTER TABLE public.knowledge_documents
    DROP CONSTRAINT IF EXISTS knowledge_documents_mime_type_check;

ALTER TABLE public.knowledge_documents
    ADD CONSTRAINT knowledge_documents_mime_type_check
    CHECK (mime_type IN ('application/pdf', 'text/plain'));

UPDATE storage.buckets
SET allowed_mime_types = ARRAY['application/pdf', 'text/plain']
WHERE id = 'bizpilot-knowledge';

DROP POLICY IF EXISTS "Users create their own knowledge documents"
    ON public.knowledge_documents;
CREATE POLICY "Users create their own knowledge documents"
    ON public.knowledge_documents
    FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

GRANT INSERT ON public.knowledge_documents TO authenticated;

DROP POLICY IF EXISTS "Users create their own knowledge chunks"
    ON public.knowledge_chunks;
CREATE POLICY "Users create their own knowledge chunks"
    ON public.knowledge_chunks
    FOR INSERT
    TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1
            FROM public.knowledge_documents AS document
            WHERE document.id = document_id
              AND document.user_id = auth.uid()
        )
    );

GRANT INSERT ON public.knowledge_chunks TO authenticated;
