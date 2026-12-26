'use client';
import type {ReactNode,ButtonHTMLAttributes} from 'react';
import PkrGlyph,{type PkrGlyphName} from '@/components/PkrGlyph';
import styles from './ProductWorkspace.module.css';
export function WorkspaceHeading({title,description,actions,eyebrow}:{title:string;description?:string;actions?:ReactNode;eyebrow?:string}){
 return <header className={styles.heading} data-pkr-workspace-heading="true"><div>{eyebrow&&<span className="v5-eyebrow">{eyebrow}</span>}<h1 className={styles.title}>{title}</h1>{description&&<p className={styles.subtitle}>{description}</p>}</div>{actions&&<div className={styles.actions}>{actions}</div>}</header>;
}
export function WorkspaceSection({title,detail,actions,children}:{title:string;detail?:string;actions?:ReactNode;children:ReactNode}){
 return <section className={styles.section} aria-label={title}><div className={styles.sectionHead}><h2 className={styles.sectionTitle}>{title}</h2>{detail&&<span className={styles.meta}>{detail}</span>}{actions}</div>{children}</section>;
}
export function WorkspaceAction({kind='secondary',icon,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{kind?:'primary'|'secondary'|'quiet';icon?:PkrGlyphName}){
 return <button type="button" {...props} data-pkr-workspace-action={kind} className={styles[kind==='primary'?'action':kind]}>{icon&&<PkrGlyph name={icon} size={18}/>} {children}</button>;
}
export function WorkspaceEmpty({title,description,icon='schedule'}:{title:string;description:string;icon?:PkrGlyphName}){
 return <div className={styles.empty} role="status" data-pkr-workspace-empty="true"><PkrGlyph name={icon} size={25}/><div><h3>{title}</h3><p>{description}</p></div></div>;
}
