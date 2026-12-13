CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.knowledge_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
    storage_path TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/pdf'
        CHECK (mime_type = 'application/pdf'),
    size_bytes INTEGER NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, storage_path),
    UNIQUE (id, user_id),
    CHECK (storage_path LIKE user_id::TEXT || '/%')
);

CREATE INDEX IF NOT EXISTS knowledge_documents_user_created_idx
    ON public.knowledge_documents (user_id, created_at DESC);

ALTER TABLE public.knowledge_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own knowledge documents"
    ON public.knowledge_documents;
CREATE POLICY "Users read their own knowledge documents"
    ON public.knowledge_documents
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete their own knowledge documents"
    ON public.knowledge_documents;
CREATE POLICY "Users delete their own knowledge documents"
    ON public.knowledge_documents
    FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

REVOKE ALL ON public.knowledge_documents FROM anon, public;
GRANT SELECT, DELETE ON public.knowledge_documents TO authenticated;
GRANT ALL ON public.knowledge_documents TO service_role;

CREATE TABLE IF NOT EXISTS public.knowledge_chunks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 12000),
    embedding extensions.vector(384) NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (document_id, chunk_index),
    FOREIGN KEY (document_id, user_id)
        REFERENCES public.knowledge_documents (id, user_id)
        ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS knowledge_chunks_user_document_idx
    ON public.knowledge_chunks (user_id, document_id);
CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_hnsw_idx
    ON public.knowledge_chunks
    USING hnsw (embedding extensions.vector_cosine_ops);

ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read their own knowledge chunks"
    ON public.knowledge_chunks;
CREATE POLICY "Users read their own knowledge chunks"
    ON public.knowledge_chunks
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

REVOKE ALL ON public.knowledge_chunks FROM anon, public;
GRANT SELECT ON public.knowledge_chunks TO authenticated;
GRANT ALL ON public.knowledge_chunks TO service_role;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'bizpilot-knowledge',
    'bizpilot-knowledge',
    false,
    10485760,
    ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Users read their own knowledge PDFs" ON storage.objects;
CREATE POLICY "Users read their own knowledge PDFs"
    ON storage.objects
    FOR SELECT
    TO authenticated
    USING (
        bucket_id = 'bizpilot-knowledge'
        AND (storage.foldername(name))[1] = (SELECT auth.uid()::TEXT)
    );

DROP POLICY IF EXISTS "Users upload their own knowledge PDFs" ON storage.objects;
CREATE POLICY "Users upload their own knowledge PDFs"
    ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'bizpilot-knowledge'
        AND (storage.foldername(name))[1] = (SELECT auth.uid()::TEXT)
    );

DROP POLICY IF EXISTS "Users delete their own knowledge PDFs" ON storage.objects;
CREATE POLICY "Users delete their own knowledge PDFs"
    ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'bizpilot-knowledge'
        AND (storage.foldername(name))[1] = (SELECT auth.uid()::TEXT)
    );
