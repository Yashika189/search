import {
    Entity,
    Column,
    PrimaryGeneratedColumn,
    CreateDateColumn,
    UpdateDateColumn,
  } from 'typeorm';
  
  @Entity({ name: 'items', synchronize: true })
  export class Item {
    @PrimaryGeneratedColumn('increment', { type: 'bigint' })
    id: string;
  
  
    @Column({
      name: 'name_en',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    nameEn: string[];
  
    @Column({
      name: 'name_ar',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    nameAr: string[];

  
    @Column({
      name: 'category_name_en',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    categoryNameEn: string[];

  
    @Column({
      name: 'brand_name',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    brandName: string[];

  
    @Column({
      name: 'keywords_en',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    keywordsEn: string[];
  
    @Column({
      name: 'keywords_ar',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    keywordsAr: string[];
  
  
    @Column({
      name: 'tags',
      type: 'text',
      array: true,
      default: () => "'{}'",
    })
    tags: string[];

    // Manual/business ranking hint (e.g. merchandising priority). Lower sorts first.
    // Search falls back to it as a tiebreak once relevance, word coverage, and phrase
    // proximity are exhausted, so items with the same content match respect curation.
    @Column({
      name: 'display_order',
      type: 'int',
      default: 0,
    })
    displayOrder: number;

    @CreateDateColumn({
      name: 'created_at',
      type: 'timestamp',
    })
    createdAt: Date;
  
    @UpdateDateColumn({
      name: 'updated_at',
      type: 'timestamp',
    })
    updatedAt: Date;
  }